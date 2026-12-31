import logging

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


logger = logging.getLogger(__name__)
MEDIA_STORAGE_ERRORS = (ImproperlyConfigured, BotoCoreError, ClientError)


def safe_storage_url(file_field, *, purpose='profile image', request=None):
    """Return an optional media URL, or use the caller's existing fallback."""
    if not file_field or not getattr(file_field, 'name', ''):
        return ''

    request_cache = None
    cache_key = file_field.name
    if request is not None:
        request_cache = getattr(request, '_rupio_storage_url_cache', None)
        if request_cache is None:
            request_cache = request._rupio_storage_url_cache = {}
        if cache_key in request_cache:
            return request_cache[cache_key]

    if (
        settings.IS_VERCEL_PRODUCTION_DEPLOYMENT
        and not settings.SUPABASE_STORAGE_CONFIGURED
    ):
        if request_cache is not None:
            request_cache[cache_key] = ''
        return ''

    try:
        url = file_field.url
    except MEDIA_STORAGE_ERRORS as exc:
        logger.warning(
            'Could not generate %s URL because media storage is unavailable (%s).',
            purpose,
            type(exc).__name__,
        )
        url = ''

    if request_cache is not None:
        request_cache[cache_key] = url
    return url
