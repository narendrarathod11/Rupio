from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from .pwa import manifest, offline_page, service_worker

urlpatterns = [
    path('manifest.webmanifest', manifest, name='pwa_manifest'),
    path('service-worker.js', service_worker, name='pwa_service_worker'),
    path('offline.html', offline_page, name='pwa_offline'),
    path('admin/', admin.site.urls),
    path('control/', include('adminpanel.urls')),
    path('', include('tracker.urls')),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
