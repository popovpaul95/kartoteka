import json
import os
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.conf import settings
from django.test import Client, TestCase
from django.utils import timezone

from . import providers
from .models import Flow, Identity, Library


class Accounts(TestCase):
    password = 'A collection password for test 591!'
    record = {'entries': {'user-local': {'status': 'playing', 'card': [None, 'Игра', 'Windows', None, None, None, None],
                                         'stores': ['epic'], 'note': 'Личная запись'}}, 'hardware': {}}

    def register(self, client, username):
        reply = client.post('/account/local/register/', {'username': username, 'password': self.password})
        self.assertEqual(reply.status_code, 200)
        self.assertTrue(reply.context['recovery'])
        return reply.context['recovery']

    def test_password_recovery_and_session_revocation(self):
        recovery = self.register(self.client, 'first')
        other = Client()
        self.assertEqual(other.post('/account/local/login/', {'username': 'first', 'password': self.password}).status_code, 302)
        cookie = self.client.cookies[settings.SESSION_COOKIE_NAME]
        self.assertTrue(cookie['httponly'])
        self.assertEqual(cookie['samesite'], 'Lax')
        self.assertEqual(self.client.get('/account/')['Referrer-Policy'], 'same-origin')
        visitor = Client()
        payload = {'username': 'first', 'password': 'A replacement password for test 512!', 'recovery': recovery}
        self.assertEqual(visitor.post('/account/local/recover/', payload).status_code, 200)
        self.assertEqual(other.get('/api/account/library/').status_code, 401)
        self.assertEqual(Client().post('/account/local/recover/', payload).status_code, 400)
        self.assertNotEqual(Library.objects.get().recovery, recovery)

    def test_isolation_conflict_and_csrf(self):
        self.register(self.client, 'first')
        state = self.client.get('/api/account/library/').json()
        data = {**state, 'library': self.record}
        url = '/api/account/library/'
        save = lambda client, value: client.put(url, value, content_type='application/json')
        csrf = Client(enforce_csrf_checks=True)
        csrf.cookies = self.client.cookies.copy()
        self.assertEqual(save(csrf, data).status_code, 403)
        self.assertEqual(save(self.client, data).status_code, 200)
        self.assertEqual(save(self.client, data).status_code, 409)
        other = Client()
        self.register(other, 'second')
        self.assertEqual(other.get(url).json()['library']['entries'], {})
        self.assertEqual(save(other, data).status_code, 409)
        self.assertEqual(self.client.get(url).json()['library'], self.record)
        self.assertIn('no-store', self.client.get(url)['Cache-Control'])
        self.client.post('/account/logout/')
        self.assertEqual(self.client.get(url).status_code, 401)

    def test_throttling(self):
        for i in range(6):
            self.assertEqual(self.client.post('/account/local/register/', {'username': 'abc', 'password': 'short'}).status_code, 400)
        self.assertEqual(self.client.post('/account/local/register/', {}).status_code, 429)

    @patch.dict(os.environ, {'KARTOTEKA_VK_CLIENT_ID': '123'})
    @patch('kartoteka.providers.identify', return_value='provider123')
    def test_oauth_browser_binding_replay_and_expiry(self, identify):
        base = '/account/social/vk/'
        def start():
            r = self.client.post(base + 'start/')
            self.assertEqual(r.status_code, 302)
            fields = parse_qs(urlsplit(r['Location']).query)
            self.assertEqual(fields['code_challenge_method'], ['S256'])
            return {'state': fields['state'][0], 'code': 'test', 'device_id': 'device'}
        fields = start()
        self.assertEqual(Client().get(base + 'callback/', fields).status_code, 400)
        self.assertEqual(self.client.get(base + 'callback/', fields).status_code, 302)
        self.assertEqual(self.client.get(base + 'callback/', fields).status_code, 400)
        self.assertEqual(Identity.objects.count(), 1)
        self.client.post('/account/logout/')
        fields = start()
        Flow.objects.all().update(expires=timezone.now())
        self.assertEqual(self.client.get(base + 'callback/', fields).status_code, 400)
        self.assertEqual(identify.call_count, 1)

    @patch.dict(os.environ, {'KARTOTEKA_STEAM_KEY': 'mock'})
    @patch('kartoteka.library.steam_rows',return_value={900: [99, 'Игра', 'Windows', '2020', None, None, None]})
    @patch('kartoteka.providers.call',return_value={'response': {'game_count': 2, 'games': [
        {'appid': 900, 'name': 'Игра'}, {'appid': 901, 'name': 'Новинка'}]}})
    def test_steam_repeat_and_private(self, call, catalog):
        self.register(self.client, 'first')
        row = Library.objects.get()
        row.library = {'entries': {'lb-99': {'status': 'done', 'note': 'Моя оценка', 'stores': ['epic'],
                       'card': catalog.return_value[900]}}, 'hardware': {}}
        row.save()
        for _ in range(2):
            self.assertEqual(self.client.post('/account/steam/', {'steamid': '76561198000000000'}).status_code, 200)
        row.refresh_from_db()
        self.assertEqual(row.revision, 1)
        entries = row.library['entries']
        self.assertEqual(entries['lb-99']['note'], 'Моя оценка')
        self.assertEqual(entries['lb-99']['status'], 'done')
        self.assertEqual(entries['lb-99']['stores'], ['epic', 'steam'])
        self.assertIn('user-steam-901', entries)
        call.return_value = {'response': {}}
        self.assertEqual(self.client.post('/account/steam/', {'steamid': '76561198000000000'}).status_code, 400)
        row.refresh_from_db()
        self.assertEqual(row.library['entries'], entries)
        self.assertEqual(row.steam_id, '76561198000000000')
        self.assertEqual(self.client.post('/account/steam/forget/').status_code, 200)
        row.refresh_from_db()
        self.assertFalse(row.steam_id)
        self.assertEqual(row.library['entries'], entries)

    @patch.dict(os.environ, {'KARTOTEKA_TELEGRAM_CLIENT_ID': '123', 'KARTOTEKA_TELEGRAM_CLIENT_SECRET': 'test'})
    @patch('kartoteka.providers.call')
    def test_telegram_signed_identity(self, call):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        now = int(timezone.now().timestamp())
        flow = SimpleNamespace(nonce='challenge', verifier='verifier')
        claims = dict(iss=providers.TELEGRAM, aud='123', sub='42', iat=now, exp=now+300, nonce=flow.nonce)
        with patch.object(providers.telegram_keys, 'get_signing_key_from_jwt',
                          return_value=SimpleNamespace(key=key.public_key(), algorithm_name='RS256')):
            for fields, expected in [({}, '42'), ({'aud': 'different'}, None), ({'nonce': 'other'}, None)]:
                call.return_value = {'id_token': jwt.encode({**claims, **fields}, key, algorithm='RS256')}
                args = ('telegram', 'code', 'state', flow, None)
                if expected:
                    self.assertEqual(providers.identify(*args), expected)
                else:
                    with self.assertRaises((jwt.PyJWTError, ValueError)):
                        providers.identify(*args)

    @patch.dict(os.environ, {'KARTOTEKA_YANDEX_CLIENT_ID': 'app', 'KARTOTEKA_VK_CLIENT_ID': 'app'})
    def test_provider_identities(self):
        flow = SimpleNamespace(verifier='verifier')
        for name, replies in [('vk', [{'access_token': 't', 'user_id': '7', 'state': 's'}, {'user': {'user_id': '7'}}]),
                              ('yandex', [{'access_token': 't'}, {'id': '7', 'client_id': 'app'}])]:
            with patch('kartoteka.providers.call', side_effect=replies):
                self.assertEqual(providers.identify(name, 'code', 's', flow, 'device'), '7')
