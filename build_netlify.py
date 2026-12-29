"""Generate same-origin proxy rules for the optional DalBuddy Docker server."""

import os
import re
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
ROUTES = ('/', '/records', '/admin', '/admin/*', '/api/*', '/health')


def build(public, backend_url, site_url):
    redirects = public / '_redirects'
    backend_url = backend_url.strip().rstrip('/')
    if not backend_url:
        redirects.unlink(missing_ok=True)
        return

    if not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::[0-9]+)?', backend_url):
        raise ValueError('DALBUDDY_BACKEND_URL must be a plain HTTPS origin with no path or credentials.')
    backend = urlsplit(backend_url)
    if backend.hostname in {'localhost', urlsplit(site_url).hostname} or backend.hostname.startswith('127.'):
        raise ValueError('DALBUDDY_BACKEND_URL must point to a separate, publicly reachable host.')
    redirects.write_text(''.join(f'{route} {backend_url}{route.replace("*", ":splat")} 200!\n' for route in ROUTES),
                         encoding='utf-8')


if __name__ == '__main__':
    build(ROOT / 'public', os.getenv('DALBUDDY_BACKEND_URL', ''), os.getenv('URL', ''))
