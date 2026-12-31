from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.cache import patch_vary_headers


SESSION_RENEWAL_KEY = '_rupio_session_renewed_at'
SESSION_RENEWAL_INTERVAL = timedelta(days=1)
PRIVATE_PATH_PREFIXES = (
    '/admin/',
    '/control/',
    '/login/',
    '/register/',
    '/logout/',
    '/profile/',
    '/change-password/',
    '/forgot-password/',
    '/verify-otp/',
    '/reset-password/',
)


class SessionPolicyMiddleware:
    """Renew active user sessions daily and keep account responses out of caches."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        self._renew_user_session(request)
        self._prevent_private_caching(request, response)
        return response

    @staticmethod
    def _renew_user_session(request):
        user = getattr(request, 'user', None)
        if not user or not user.is_authenticated or user.is_staff or user.is_superuser:
            return

        now = timezone.now()
        renewal_value = request.session.get(SESSION_RENEWAL_KEY, '')
        renewed_at = parse_datetime(renewal_value) if isinstance(renewal_value, str) else None
        if renewed_at is not None and timezone.is_naive(renewed_at):
            renewed_at = timezone.make_aware(renewed_at, timezone.get_current_timezone())

        if renewed_at is None or now - renewed_at >= SESSION_RENEWAL_INTERVAL:
            request.session.set_expiry(settings.SESSION_COOKIE_AGE)
            request.session[SESSION_RENEWAL_KEY] = now.isoformat()

    @staticmethod
    def _prevent_private_caching(request, response):
        user = getattr(request, 'user', None)
        private_path = request.path_info.startswith(PRIVATE_PATH_PREFIXES)
        if (user and user.is_authenticated) or private_path:
            response['Cache-Control'] = 'private, no-store, no-cache, must-revalidate, max-age=0'
            response['Pragma'] = 'no-cache'
            response['Expires'] = '0'
            patch_vary_headers(response, ('Cookie',))
