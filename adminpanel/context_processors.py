from django.conf import settings

from .models import PlatformSettings


def admin_brand(request):
    if not request.path_info.startswith('/control/'):
        return {}
    config = PlatformSettings.objects.only('application_name', 'description').filter(singleton=1).first()
    return {
        'admin_application_name': config.application_name if config else 'RUPIO',
        'admin_application_description': config.description if config else 'Personal Finance Management',
        'admin_profile_media_available': (
            not settings.IS_VERCEL_PRODUCTION_DEPLOYMENT
            or settings.SUPABASE_STORAGE_CONFIGURED
        ),
    }
