from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tracker', '0005_passwordresetrequest'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='transaction',
            index=models.Index(
                fields=['user', '-date', '-created_at'],
                condition=models.Q(deleted_at__isnull=True),
                name='txn_user_recent_idx',
            ),
        ),
        migrations.AddIndex(
            model_name='transaction',
            index=models.Index(
                fields=['user', 'transaction_type', 'date'],
                condition=models.Q(deleted_at__isnull=True),
                name='txn_user_type_date_idx',
            ),
        ),
    ]
