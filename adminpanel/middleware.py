from django.core.cache import cache
from django.http import HttpResponse

from .models import PlatformSettings


class MaintenanceModeMiddleware:
    """Gate the user application during maintenance while leaving control access available."""
    PUBLIC_PATH_PREFIXES = (
        '/control/',
        '/admin/',
        '/static/',
        '/media/',
        '/service-worker.js',
        '/manifest.webmanifest',
        '/offline.html',
    )

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path_info
        staff_bypass = request.user.is_authenticated and request.user.is_staff
        if not path.startswith(self.PUBLIC_PATH_PREFIXES) and not staff_bypass:
            enabled = cache.get('rupio-maintenance-mode')
            if enabled is None:
                try:
                    enabled = PlatformSettings.objects.filter(singleton=1, maintenance_mode=True).exists()
                except Exception:
                    enabled = False
                cache.set('rupio-maintenance-mode', enabled, 10)
            if enabled and not (request.user.is_authenticated and request.user.is_staff):
                return HttpResponse('<!doctype html><title>RUPIO maintenance</title><main style="font:16px system-ui;max-width:560px;margin:15vh auto;padding:24px"><h1>We’ll be back soon</h1><p>RUPIO is temporarily unavailable for maintenance. Please try again shortly.</p></main>', status=503, content_type='text/html; charset=utf-8')
        return self.get_response(request)
