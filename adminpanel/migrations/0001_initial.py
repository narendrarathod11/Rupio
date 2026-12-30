import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def seed_default_categories(apps, schema_editor):
    Category = apps.get_model('adminpanel', 'DefaultCategory')
    defaults = [
        ('Food', 'expense', 'bi-cup-hot'), ('Shopping', 'expense', 'bi-bag'),
        ('Transportation', 'expense', 'bi-car-front'), ('Entertainment', 'expense', 'bi-film'),
        ('Bills', 'expense', 'bi-receipt'), ('Healthcare', 'expense', 'bi-heart-pulse'),
        ('Education', 'expense', 'bi-book'), ('Other', 'expense', 'bi-three-dots'),
        ('Salary', 'income', 'bi-cash-stack'), ('Freelancing', 'income', 'bi-laptop'),
        ('Business', 'income', 'bi-briefcase'), ('Investment', 'income', 'bi-graph-up'),
        ('Other', 'income', 'bi-three-dots'),
    ]
    for name, category_type, icon in defaults:
        Category.objects.get_or_create(name=name, category_type=category_type, defaults={'icon': icon})


class Migration(migrations.Migration):
    initial = True
    dependencies = [migrations.swappable_dependency(settings.AUTH_USER_MODEL)]

    operations = [
        migrations.CreateModel(
            name='AuditLog',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('category', models.CharField(default='admin', max_length=40)),
                ('severity', models.CharField(choices=[('info', 'Info'), ('warning', 'Warning'), ('error', 'Error')], default='info', max_length=10)),
                ('action', models.CharField(max_length=120)),
                ('description', models.TextField()),
                ('object_type', models.CharField(blank=True, max_length=80)),
                ('object_id', models.CharField(blank=True, max_length=80)),
                ('ip_address', models.GenericIPAddressField(blank=True, null=True)),
                ('metadata', models.JSONField(blank=True, default=dict)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('actor', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='admin_audit_events', to=settings.AUTH_USER_MODEL)),
            ],
            options={'ordering': ['-created_at']},
        ),
        migrations.CreateModel(
            name='DefaultCategory',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=100)),
                ('category_type', models.CharField(choices=[('income', 'Income'), ('expense', 'Expense')], max_length=10)),
                ('icon', models.CharField(blank=True, default='bi-tag', max_length=60)),
                ('description', models.CharField(blank=True, max_length=240)),
                ('is_active', models.BooleanField(default=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={'ordering': ['category_type', 'name']},
        ),
        migrations.CreateModel(
            name='PlatformSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('singleton', models.PositiveSmallIntegerField(default=1, editable=False, unique=True)),
                ('application_name', models.CharField(default='RUPIO', max_length=100)),
                ('description', models.CharField(default='Personal Finance Management', max_length=240)),
                ('support_email', models.EmailField(blank=True, default='', max_length=254)),
                ('default_currency', models.CharField(default='INR', max_length=3)),
                ('allow_registrations', models.BooleanField(default=True)),
                ('maintenance_mode', models.BooleanField(default=False)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('updated_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
            ],
        ),
        migrations.AddConstraint(
            model_name='defaultcategory',
            constraint=models.UniqueConstraint(fields=('name', 'category_type'), name='unique_admin_default_category'),
        ),
        migrations.RunPython(seed_default_categories, migrations.RunPython.noop),
    ]
