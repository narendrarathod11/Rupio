from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Copy local profile photos to the configured persistent media storage.'

    def handle(self, *args, **options):
        if not getattr(settings, 'SUPABASE_STORAGE_CONFIGURED', False):
            raise CommandError(
                'Configure all SUPABASE_STORAGE_* variables before copying profile photos.'
            )

        media_root = Path(settings.MEDIA_ROOT)
        photo_root = media_root / 'profile_photos'
        if not photo_root.is_dir():
            self.stdout.write('No local profile photos found.')
            return

        copied = 0
        skipped = 0
        for source_path in sorted(photo_root.rglob('*')):
            if not source_path.is_file():
                continue

            storage_name = source_path.relative_to(media_root).as_posix()
            if default_storage.exists(storage_name):
                skipped += 1
                continue

            with source_path.open('rb') as source_file:
                saved_name = default_storage.save(
                    storage_name,
                    File(source_file, name=source_path.name),
                )

            if saved_name != storage_name or not default_storage.exists(storage_name):
                raise CommandError(
                    'Storage did not confirm the expected profile-photo object path.'
                )
            copied += 1

        self.stdout.write(
            self.style.SUCCESS(
                f'Copied {copied} profile photo(s); skipped {skipped} already in storage. '
                'Local originals were kept.'
            )
        )
