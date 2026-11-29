import base64
import hashlib
import hmac
import os
from urllib.parse import urlencode

import jwt
import requests
from django.conf import settings

NAMES = {'yandex': 'Яндекс ID', 'vk': 'VK ID', 'telegram': 'Telegram'}
AUTH = {'yandex': 'https://oauth.yandex.ru/authorize', 'vk': 'https://id.vk.ru/authorize',
        'telegram': 'https://oauth.telegram.org/auth'}
TELEGRAM = 'https://oauth.telegram.org'
telegram_keys = jwt.PyJWKClient(TELEGRAM + '/.well-known/jwks.json', timeout=8)


def credentials(provider):
    prefix = 'KARTOTEKA_' + provider.upper()
    return os.getenv(prefix + '_CLIENT_ID', ''), os.getenv(prefix + '_CLIENT_SECRET', '')


def enabled(provider):
    client, secret = credentials(provider)
    return provider in NAMES and bool(client and (secret or provider == 'vk'))


def callback(provider):
    return settings.ORIGIN + '/account/social/' + provider + '/callback/'


def authorize(provider, state, flow):
    challenge = base64.urlsafe_b64encode(hashlib.sha256(flow.verifier.encode()).digest()).decode().rstrip('=')
    fields = dict(response_type='code', client_id=credentials(provider)[0], redirect_uri=callback(provider),
                  code_challenge=challenge, code_challenge_method='S256', state=state)
    if provider == 'telegram':
        fields.update(scope='openid', nonce=flow.nonce)
    if provider == 'yandex':
        fields.update(scope='login:info')
    return AUTH[provider] + '?' + urlencode(fields)


def call(method, url, **kwargs):
    response = requests.request(method, url, timeout=(4, 10), allow_redirects=False, **kwargs)
    if response.status_code != 200:
        raise ValueError('Сервис недоступен')
    return response.json()


def identify(provider, code, state, flow, device_id):
    client, secret = credentials(provider)
    params = dict(grant_type='authorization_code', client_id=client, redirect_uri=callback(provider),
                  code_verifier=flow.verifier)
    if provider == 'telegram':
        tokens = call('POST', TELEGRAM + '/token', auth=(client, secret), data={**params, 'code': code})
        token = tokens['id_token']
        jwk = telegram_keys.get_signing_key_from_jwt(token)
        claims = jwt.decode(token, jwk.key, algorithms=[jwk.algorithm_name] if jwk.algorithm_name in
                            ('RS256', 'ES256', 'EdDSA', 'ES256K') else [], audience=client, issuer=TELEGRAM,
                            options={'require': ['sub', 'aud', 'iss', 'iat', 'exp', 'nonce']})
        if not hmac.compare_digest(claims['nonce'], flow.nonce):
            raise ValueError('Неверная привязка ответа')
        subject = claims['sub']
    elif provider == 'vk':
        if not device_id or len(device_id) > 512:
            raise ValueError('Отсутствует device_id')
        tokens = call('POST', 'https://id.vk.ru/oauth2/auth', params={**params, 'device_id': device_id,
                      'state': state}, data={'code': code})
        if not hmac.compare_digest(tokens['state'], state):
            raise ValueError('Неверный ответ VK')
        user = call('POST', 'https://id.vk.ru/oauth2/user_info', params={'client_id': client},
                    data={'access_token': tokens['access_token']})['user']
        subject = user['user_id']
        if str(tokens['user_id']) != str(subject):
            raise ValueError('Несовпадение идентификаторов VK')
    else:
        tokens = call('POST', 'https://oauth.yandex.ru/token', auth=(client, secret), data={**params, 'code': code})
        info = call('GET', 'https://login.yandex.ru/info', params={'format': 'json'},
                    headers={'Authorization': 'OAuth ' + tokens['access_token']})
        if info['client_id'] != client:
            raise ValueError('Неверное приложение Яндекс ID')
        subject = info['id']
    if not isinstance(subject, (str, int)) or not str(subject).strip() or len(str(subject)) > 255:
        raise ValueError('Пустой идентификатор пользователя')
    return str(subject)
