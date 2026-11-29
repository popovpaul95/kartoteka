import os
from urllib.parse import quote

from django.core.wsgi import get_wsgi_application
from django.conf import settings
from whitenoise import WhiteNoise

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'kartoteka.settings')
app = get_wsgi_application()
site = settings.SITE_DIR
if not (site / 'assets/catalog/publication.json').is_file():
    raise RuntimeError('KARTOTEKA_SITE_DIR должен указывать на проверенную публичную сборку Pages')
assets = WhiteNoise(app)
for folder in ('assets', 'src'):
    assets.add_files(str(site / folder), prefix='/' + folder + '/')

# Меняющиеся публичные данные читает тот же портал, который публикуют ежедневные Actions.
FEEDS = {'/src/library.json.gz', '/src/platforms.json'} | {
    '/assets/catalog/' + name + '.json' for name in ('editions', 'metacritic', 'ratings', 'exclusives', 'versions')}
PUBLIC = 'https://popovpaul95.github.io/kartoteka'


def application(environ, start_response):
    path = environ.get('PATH_INFO', '')
    if not settings.DEV and path in FEEDS and environ.get('REQUEST_METHOD') in ('GET', 'HEAD'):
        start_response('302 Found', [('Location', PUBLIC + quote(path)), ('Cache-Control', 'no-store'),
                                     ('Referrer-Policy', 'no-referrer')])
        return [b'']
    return assets(environ, start_response)
