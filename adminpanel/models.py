from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    INFO = 'info'
    WARNING = 'warning'
    ERROR = 'error'
    SEVERITY_CHOICES = [(INFO, 'Info'), (WARNING, 'Warning'), (ERROR, 'Error')]

    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='admin_audit_events')
    category = models.CharField(max_length=40, default='admin')
    severity = models.CharField(max_length=10, choices=SEVERITY_CHOICES, default=INFO)
    action = models.CharField(max_length=120)
    description = models.TextField()
    object_type = models.CharField(max_length=80, blank=True)
    object_id = models.CharField(max_length=80, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.action} — {self.created_at:%Y-%m-%d %H:%M}'


class DefaultCategory(models.Model):
    INCOME = 'income'
    EXPENSE = 'expense'
    TYPE_CHOICES = [(INCOME, 'Income'), (EXPENSE, 'Expense')]

    name = models.CharField(max_length=100)
    category_type = models.CharField(max_length=10, choices=TYPE_CHOICES)
    icon = models.CharField(max_length=60, blank=True, default='bi-tag')
    description = models.CharField(max_length=240, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['category_type', 'name']
        constraints = [models.UniqueConstraint(fields=['name', 'category_type'], name='unique_admin_default_category')]

    def __str__(self):
        return f'{self.name} ({self.category_type})'


class PlatformSettings(models.Model):
    singleton = models.PositiveSmallIntegerField(default=1, unique=True, editable=False)
    application_name = models.CharField(max_length=100, default='RUPIO')
    description = models.CharField(max_length=240, default='Personal Finance Management')
    support_email = models.EmailField(blank=True, default='')
    default_currency = models.CharField(max_length=3, default='INR')
    allow_registrations = models.BooleanField(default=True)
    maintenance_mode = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    def save(self, *args, **kwargs):
        self.singleton = 1
        super().save(*args, **kwargs)

    @classmethod
    def current(cls):
        obj, _ = cls.objects.get_or_create(singleton=1)
        return obj
