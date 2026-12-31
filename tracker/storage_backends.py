from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.files.storage import Storage


class UnconfiguredSupabaseStorage(Storage):
    """Fail closed when production media storage has not been configured."""

    @staticmethod
    def _raise_unconfigured():
        missing = ', '.join(settings.SUPABASE_STORAGE_MISSING_ENV)
        raise ImproperlyConfigured(
            'Persistent media storage is unavailable. Configure these missing '
            f'environment variables: {missing}'
        )

    def _open(self, name, mode='rb'):
        self._raise_unconfigured()

    def _save(self, name, content):
        self._raise_unconfigured()

    def delete(self, name):
        self._raise_unconfigured()

    def exists(self, name):
        self._raise_unconfigured()

    def listdir(self, path):
        self._raise_unconfigured()

    def size(self, name):
        self._raise_unconfigured()

    def url(self, name):
        self._raise_unconfigured()

    def path(self, name):
        self._raise_unconfigured()
