import logging

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


logger = logging.getLogger(__name__)
MEDIA_STORAGE_ERRORS = (ImproperlyConfigured, BotoCoreError, ClientError)


def safe_storage_url(file_field, *, purpose='profile image'):
    """Return an optional media URL, or use the caller's existing fallback."""
    if not file_field or not getattr(file_field, 'name', ''):
        return ''

    if (
        settings.IS_VERCEL_PRODUCTION_DEPLOYMENT
        and not settings.SUPABASE_STORAGE_CONFIGURED
    ):
        return ''

    try:
        return file_field.url
    except MEDIA_STORAGE_ERRORS as exc:
        logger.warning(
            'Could not generate %s URL because media storage is unavailable (%s).',
            purpose,
            type(exc).__name__,
        )
        return ''
