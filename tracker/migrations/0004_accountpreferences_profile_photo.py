from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tracker', '0003_transaction_deleted_at'),
    ]

    operations = [
        migrations.AddField(
            model_name='accountpreferences',
            name='profile_photo',
            field=models.FileField(blank=True, upload_to='profile_photos/%Y/%m/'),
        ),
    ]
