"""Запуск на одном сервере с постоянным диском и TLS-прокси."""
import os
import secrets
import subprocess
import sys
from pathlib import Path

os.chdir(Path(__file__).resolve().parent)
os.umask(0o077)
if sys.argv[1:] == ['--dev']:
    os.environ['KARTOTEKA_DEV'] = '1'
    data = Path(os.environ.get('KARTOTEKA_DATA', Path.home() / '.local/share/kartoteka-account')).resolve()
    site = Path(os.environ.get('KARTOTEKA_SITE_DIR', Path.cwd().parent / '_site')).resolve()
    if data.is_relative_to(site) or data.is_relative_to(Path.cwd().parent):
        raise SystemExit('Укажите приватную папку данных вне сборки и исходников')
    data.mkdir(parents=True, exist_ok=True, mode=0o700)
    key_file = data / '.dev-secret'
    if not key_file.exists():
        with key_file.open('x') as f:
            f.write(secrets.token_urlsafe(56))
    os.environ.setdefault('KARTOTEKA_SECRET_KEY', key_file.read_text().strip())
elif sys.argv[1:]:
    raise SystemExit('Использование: python start.py [--dev]')
subprocess.run([sys.executable, 'manage.py', 'migrate', '--noinput'], check=True)
subprocess.run([sys.executable, 'manage.py', 'clearsessions'], check=True)
os.execv(sys.executable, [sys.executable, '-m', 'gunicorn', '--bind', '127.0.0.1:' + os.getenv('PORT', '8770'),
                           '--workers', '2', '--threads', '2', '--timeout', '90', 'kartoteka.wsgi:application'])
