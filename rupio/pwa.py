from pathlib import Path

from django.conf import settings
from django.http import HttpResponse
from django.views.decorators.http import require_GET


def _pwa_file_response(filename, content_type, *, service_worker=False):
    file_path = Path(settings.BASE_DIR) / 'static' / 'pwa' / filename
    response = HttpResponse(file_path.read_bytes(), content_type=content_type)
    response['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    response['X-Content-Type-Options'] = 'nosniff'
    if service_worker:
        response['Service-Worker-Allowed'] = '/'
    return response


@require_GET
def manifest(request):
    return _pwa_file_response('manifest.webmanifest', 'application/manifest+json; charset=utf-8')


@require_GET
def service_worker(request):
    return _pwa_file_response(
        'service-worker.js',
        'application/javascript; charset=utf-8',
        service_worker=True,
    )


@require_GET
def offline_page(request):
    return _pwa_file_response('offline.html', 'text/html; charset=utf-8')
