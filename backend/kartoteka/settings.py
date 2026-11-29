import os
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

BASE = Path(__file__).resolve().parents[1]
DEV = os.getenv('KARTOTEKA_DEV') == '1'
DEBUG = False
ORIGIN = os.getenv('KARTOTEKA_ORIGIN', 'http://127.0.0.1:8770' if DEV else '').rstrip('/')
origin = urlsplit(ORIGIN)
if (origin.scheme not in ('https', 'http') or not origin.hostname or origin.path or origin.query
        or origin.fragment or origin.username or origin.password or
        origin.scheme == 'http' and not (DEV and origin.hostname in ('localhost', '127.0.0.1'))):
    raise ImproperlyConfigured('Укажите HTTPS-адрес кабинета в KARTOTEKA_ORIGIN')
ALLOWED_HOSTS = [origin.hostname]
SITE_DIR = Path(os.environ.get('KARTOTEKA_SITE_DIR', BASE.parent / '_site')).resolve()
DATA = Path(os.environ.get('KARTOTEKA_DATA', Path.home() / '.local/share/kartoteka-account')).resolve()
if DATA.is_relative_to(SITE_DIR) or DATA.is_relative_to(BASE.parent):
    raise ImproperlyConfigured('Храните базу отдельно от каталога и исходников')
DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
SECRET_KEY = os.environ.get('KARTOTEKA_SECRET_KEY', '')
if len(SECRET_KEY) < 50:
    raise ImproperlyConfigured('Задайте постоянный случайный KARTOTEKA_SECRET_KEY длиной от 50 символов')
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': DATA / 'library.sqlite3',
                         'OPTIONS': {'timeout': 15, 'transaction_mode': 'IMMEDIATE'}}}
ROOT_URLCONF = 'kartoteka.urls'
WSGI_APPLICATION = 'kartoteka.wsgi.application'
INSTALLED_APPS = ['django.contrib.auth', 'django.contrib.contenttypes', 'django.contrib.sessions', 'kartoteka']
MIDDLEWARE = ['django.middleware.security.SecurityMiddleware', 'django.middleware.clickjacking.XFrameOptionsMiddleware',
              'django.contrib.sessions.middleware.SessionMiddleware', 'django.middleware.csrf.CsrfViewMiddleware',
              'django.contrib.auth.middleware.AuthenticationMiddleware', 'kartoteka.views.private_responses']
TEMPLATES = [{'BACKEND': 'django.template.backends.django.DjangoTemplates', 'DIRS': [BASE / 'templates'],
              'OPTIONS': {'context_processors': ['django.template.context_processors.request']}}]
PASSWORD_HASHERS = ['django.contrib.auth.hashers.Argon2PasswordHasher']
AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 15}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'}]
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https') if os.getenv('KARTOTEKA_TRUST_PROXY') == '1' else None
SECURE_SSL_REDIRECT = not DEV
SECURE_HSTS_SECONDS = 0 if DEV else 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEV and os.getenv('KARTOTEKA_HSTS_SUBDOMAINS') == '1'
SECURE_HSTS_PRELOAD = SECURE_HSTS_INCLUDE_SUBDOMAINS and os.getenv('KARTOTEKA_HSTS_PRELOAD') == '1'
SECURE_REFERRER_POLICY = 'same-origin'
SESSION_COOKIE_NAME = 'kartoteka_dev' if DEV else '__Host-kartoteka'
SESSION_COOKIE_HTTPONLY = CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEV
SESSION_COOKIE_SAMESITE = CSRF_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_NAME = 'kartoteka_dev_csrf' if DEV else '__Host-kartoteka-csrf'
SESSION_COOKIE_AGE = 7 * 86400
DATA_UPLOAD_MAX_MEMORY_SIZE = 24 * 1024 * 1024
DATA_UPLOAD_MAX_NUMBER_FIELDS = 12
LANGUAGE_CODE = 'ru'
TIME_ZONE = 'UTC'
USE_TZ = True
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
LOGIN_URL = '/account/'
CSRF_FAILURE_VIEW = 'kartoteka.views.csrf_failure'
# Ошибки провайдера и query callback могут содержать одноразовые коды.
LOGGING = {'version': 1, 'disable_existing_loggers': False, 'handlers': {'discard': {'class': 'logging.NullHandler'}},
           'loggers': {'django.request': {'handlers': ['discard'], 'propagate': False},
                       'django.security.csrf': {'handlers': ['discard'], 'propagate': False}}}
