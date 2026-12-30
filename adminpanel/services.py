import logging

from .models import AuditLog

logger = logging.getLogger('adminpanel.audit')


def record_event(request, action, description, *, category='admin', severity=AuditLog.INFO, obj=None, metadata=None):
    ip = request.META.get('REMOTE_ADDR')
    try:
        event = AuditLog.objects.create(
            actor=request.user if request.user.is_authenticated else None,
            category=category,
            severity=severity,
            action=action,
            description=description,
            object_type=obj.__class__.__name__ if obj else '',
            object_id=str(obj.pk) if obj and obj.pk else '',
            ip_address=ip,
            metadata=metadata or {},
        )
        logger.info('%s: %s', action, description, extra={'audit_id': event.pk})
        return event
    except Exception:
        logger.exception('Could not persist administrative audit event: %s', action)
        raise
