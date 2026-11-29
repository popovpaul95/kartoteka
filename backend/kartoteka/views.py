import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from datetime import timedelta
from functools import lru_cache

import jwt
import requests
from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import F
from django.http import HttpResponse, JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.html import json_script
from django.views.decorators.http import require_GET, require_POST, require_http_methods

from . import providers
from .library import import_steam, validate_library
from .models import Attempt, Flow, Identity, Library


def private_responses(handler):
    def middleware(request):
        response = handler(request)
        response['Cache-Control'] = 'private, no-store'
        response['Referrer-Policy'] = 'same-origin'
        if not response.has_header('Content-Security-Policy'):
            response['Content-Security-Policy'] = ("default-src 'none'; style-src 'unsafe-inline'; form-action 'self' "
                "https://oauth.yandex.ru https://id.vk.ru https://oauth.telegram.org; frame-ancestors 'none'; base-uri 'none'")
        return response
    return middleware


def csrf_failure(request, reason=''):
    return HttpResponse('Сеанс формы истёк. Обновите страницу и повторите действие.', status=403)


def digest(value):
    return hmac.new(settings.SECRET_KEY.encode(), value.encode(), hashlib.sha256).hexdigest()


def limited(request, purpose, limit, subject=None):
    now = timezone.now()
    ip = request.META.get('REMOTE_ADDR', '')
    # Заголовок с адресом допустим лишь за прокси, который полностью перезаписывает его.
    if settings.SECURE_PROXY_SSL_HEADER:
        ip = request.META.get('HTTP_X_REAL_IP') or ip
    keys = [purpose + ':ip:' + ip]
    if subject:
        keys.append(purpose + ':id:' + subject)
    with transaction.atomic():
        Attempt.objects.filter(expires__lte=now).delete()
        denied = False
        for raw in keys:
            row, _ = Attempt.objects.get_or_create(key=digest(raw), defaults={'expires': now + timedelta(minutes=15)})
            if row.count >= limit:
                denied = True
            else:
                Attempt.objects.filter(pk=row.pk).update(count=F('count') + 1)
    return denied


def profile(user):
    return Library.objects.get_or_create(owner=user)[0]


def account_page(request, message='', status=200, recovery=''):
    linked = set(Identity.objects.filter(owner=request.user).values_list('provider', flat=True)) if request.user.is_authenticated else set()
    options = [(k, v, providers.enabled(k), k in linked) for k, v in providers.NAMES.items()]
    return render(request, 'account.html', {'message': message, 'recovery': recovery, 'options': options,
                  'steam_enabled': bool(os.getenv('KARTOTEKA_STEAM_KEY')), 'profile': profile(request.user) if request.user.is_authenticated else None}, status=status)


@require_GET
def account(request):
    return account_page(request)


def signed_in(request, user):
    login(request, user)
    request.session['authenticated_at'] = time.time()


@require_POST
def local(request, action):
    if action not in ('login', 'register', 'recover', 'password'):
        return HttpResponse(status=404)
    username = request.POST.get('username', '').strip().lower()[:150]
    password = request.POST.get('password', '')
    if limited(request, action, 6 if action != 'login' else 20, username):
        return account_page(request, 'Слишком много попыток. Повторите через 15 минут.', 429)
    if not 1 <= len(password) <= 128:
        return account_page(request, 'Длина пароля должна быть от 15 до 128 символов.', 400)
    if action == 'login':
        user = authenticate(request, username=username, password=password)
        if not user:
            return account_page(request, 'Не удалось войти. Проверьте логин и пароль.', 400)
        signed_in(request, user)
        return redirect('/#collection')
    if action == 'password':
        if not request.user.is_authenticated or not request.user.check_password(request.POST.get('current', '')[:129]):
            return account_page(request, 'Проверьте текущий пароль.', 400)
        user = request.user
    else:
        if request.user.is_authenticated:
            return redirect('/account/')
        if not re.fullmatch(r'[a-z0-9][a-z0-9.-]{2,39}', username):
            return account_page(request, 'Логин должен содержать 3–40 символов: латиницу, цифры, точку или дефис.', 400)
        user = User(username=username)
    try:
        validate_password(password, user)
    except ValidationError as exc:
        return account_page(request, ' '.join(exc.messages), 400)
    new_code = secrets.token_urlsafe(32)
    try:
        with transaction.atomic():
            if action == 'register':
                user = User.objects.create_user(username=username, password=password)
            elif action == 'recover':
                user = User.objects.filter(username=username).first()
                expected = digest(request.POST.get('recovery', '')[:100])
                if not user or not Library.objects.filter(owner=user, recovery=expected).exists():
                    return account_page(request, 'Не удалось восстановить доступ по этим данным.', 400)
            if action != 'register':
                user.set_password(password)
                user.save(update_fields=['password'])
            record = profile(user)
            record.recovery = digest(new_code)
            record.save(update_fields=['recovery'])
    except IntegrityError:
        return account_page(request, 'Регистрация с этими данными недоступна.', 400)
    if action == 'password':
        update_session_auth_hash(request, user)
    signed_in(request, user)
    return account_page(request, 'Сохраните новый одноразовый код восстановления.', recovery=new_code)


@require_POST
def signout(request):
    logout(request)
    return redirect('/account/')


@require_POST
def social_start(request, provider):
    if not providers.enabled(provider):
        return account_page(request, 'Этот способ входа пока не настроен.', 503)
    if limited(request, 'social', 30):
        return account_page(request, 'Повторите через 15 минут.', 429)
    if request.user.is_authenticated and time.time() - request.session.get('authenticated_at', 0) > 600:
        return account_page(request, 'Для привязки нового способа входа выйдите и войдите заново.', 403)
    if not request.session.session_key:
        request.session.create()
    now = timezone.now()
    Flow.objects.filter(expires__lte=now).delete()
    state = secrets.token_urlsafe(32)
    flow = Flow.objects.create(state=digest(state), session=request.session.session_key, provider=provider,
                               verifier=secrets.token_urlsafe(48), nonce=secrets.token_urlsafe(32),
                               expires=now + timedelta(minutes=10))
    return redirect(providers.authorize(provider, state, flow))


@require_GET
def social_callback(request, provider):
    state, code = request.GET.get('state', ''), request.GET.get('code', '')
    if not providers.enabled(provider) or not 20 <= len(state) <= 128:
        return account_page(request, 'Запрос входа недействителен.', 400)
    with transaction.atomic():
        flow = Flow.objects.filter(pk=digest(state), provider=provider, session=request.session.session_key,
                                   expires__gt=timezone.now()).first()
        if not flow:
            return account_page(request, 'Запрос входа истёк. Начните вход заново.', 400)
        flow.delete()
    if not code or len(code) > 4096:
        return account_page(request, 'Авторизация отменена или код отсутствует.', 400)
    try:
        subject = providers.identify(provider, code, state, flow, request.GET.get('device_id'))
    except (requests.RequestException, jwt.PyJWTError, ValueError, KeyError, TypeError):
        return account_page(request, 'Не удалось подтвердить вход у провайдера. Попробуйте ещё раз.', 400)
    with transaction.atomic():
        identity = Identity.objects.select_related('owner').filter(provider=provider, subject=subject).first()
        if request.user.is_authenticated:
            if identity and identity.owner_id != request.user.pk:
                return account_page(request, 'Этот способ входа уже связан с другим кабинетом.', 409)
            if not identity:
                Identity.objects.create(provider=provider, subject=subject, owner=request.user)
            return redirect('/account/')
        if identity:
            user = identity.owner
        else:
            user = User.objects.create_user(username='social_' + secrets.token_hex(16), first_name=providers.NAMES[provider])
            Identity.objects.create(provider=provider, subject=subject, owner=user)
            profile(user)
    if not user.is_active:
        return account_page(request, 'Вход недоступен.', 403)
    signed_in(request, user)
    return redirect('/#collection')


@lru_cache(maxsize=2)
def portal_template(path, modified):
    html = path.read_text()
    if 'data-hosting="pages"' not in html or 'id="accountLink"' not in html:
        raise RuntimeError('Укажите публичную сборку с поддержкой кабинета')
    code = html.rsplit('<script>', 1)[1].split('</script>', 1)[0]
    fingerprint = base64.b64encode(hashlib.sha256(code.encode()).digest()).decode()
    return html, fingerprint


@login_required
@require_GET
def catalog(request):
    row = profile(request.user)
    path = settings.SITE_DIR / 'index.html'
    html, fingerprint = portal_template(path, path.stat().st_mtime_ns)
    state = {'account': request.user.pk, 'label': request.user.first_name or request.user.username,
             'revision': row.revision, 'library': row.library, 'csrf': get_token(request)}
    response = HttpResponse(html.replace('</head>', str(json_script(state, 'cloudSession')) + '</head>', 1))
    response['Content-Security-Policy'] = (
        f"default-src 'self'; script-src 'self' 'sha256-{fingerprint}'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' https: data: blob:; connect-src 'self' https:; worker-src 'self' blob:; "
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    return response


@require_GET
def session_info(request):
    return JsonResponse({'account': request.user.pk if request.user.is_authenticated else None})


@require_http_methods(['GET', 'PUT'])
def library_api(request):
    if not request.user.is_authenticated:
        return JsonResponse({'error': 'Войдите в кабинет'}, status=401)
    row = profile(request.user)
    if request.method == 'GET':
        return JsonResponse({'account': request.user.pk, 'revision': row.revision, 'library': row.library})
    if request.content_type != 'application/json':
        return JsonResponse({'error': 'Нужен JSON'}, status=415)
    try:
        body = json.loads(request.body)
        if type(body.get('account')) is not int or body['account'] != request.user.pk:
            return JsonResponse({'error': 'Сеанс изменился'}, status=409)
        revision = body['revision']
        if type(revision) is not int or revision != row.revision:
            return JsonResponse({'error': 'Библиотека изменилась'}, status=409)
        validate_library(body['library'])
    except (KeyError, AttributeError, ValueError, TypeError, OverflowError, RecursionError):
        return JsonResponse({'error': 'Некорректные данные библиотеки'}, status=400)
    changed = Library.objects.filter(pk=row.pk, revision=revision).update(library=body['library'], revision=F('revision') + 1)
    return JsonResponse({'revision': revision + 1}) if changed else JsonResponse({'error': 'Конфликт версий'}, status=409)


@login_required
@require_POST
def steam(request):
    key = os.getenv('KARTOTEKA_STEAM_KEY')
    steamid = request.POST.get('steamid', '')
    if not key or not re.fullmatch(r'7656119\d{10}', steamid):
        return account_page(request, 'Для импорта нужны настроенный ключ сервера и SteamID64 вашего профиля.', 400)
    if limited(request, 'steam', 5, str(request.user.pk)):
        return account_page(request, 'Повторите через 15 минут.', 429)
    try:
        result = providers.call('GET', 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/',
                                params=dict(key=key, steamid=steamid, include_appinfo=1, include_played_free_games=1))
        data = result['response']
        items = data.get('games', [])
        if not isinstance(items, list) or data.get('game_count') != len(items) or len(items) > 50000:
            raise ValueError()
    except (requests.RequestException, TypeError, KeyError, ValueError):
        return account_page(request, 'Steam не вернул библиотеку. Проверьте SteamID и видимость «Доступ к игровой информации».', 400)
    # Сеть и чтение справочника не удерживают блокировку базы.
    from .library import steam_rows
    steam_rows()
    with transaction.atomic():
        row = profile(request.user)
        changed = import_steam(row.library, items)
        if changed:
            if len(json.dumps(row.library, ensure_ascii=False).encode()) > settings.DATA_UPLOAD_MAX_MEMORY_SIZE - 1024:
                return account_page(request, 'Размер библиотеки превышает лимит кабинета.', 400)
            validate_library(row.library)
            row.revision += 1
        row.steam_id = steamid
        row.steam_synced_at = timezone.now()
        row.save(update_fields=['steam_id', 'steam_synced_at'] + (['library', 'revision'] if changed else []))
    return account_page(request, f'Игр получено от Steam: {len(items)}. Записей обновлено: {changed}.')


@login_required
@require_POST
def forget_steam(request):
    Library.objects.filter(owner=request.user).update(steam_id='', steam_synced_at=None)
    return account_page(request, 'Привязка Steam снята. Игры сохранены в вашей библиотеке.')
