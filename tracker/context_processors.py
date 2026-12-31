from datetime import date

from django.db.models import Q, Sum
from django.utils import timezone

from .models import Budget, Transaction
from .storage_utils import safe_storage_url


def sidebar_profile(request):
    user = request.user
    if not user.is_authenticated:
        return {}

    today = timezone.localdate()
    name = user.get_full_name().strip() or user.get_username()
    name_parts = name.split()
    initials = ''.join(part[0] for part in (name_parts[:1] if len(name_parts) < 2 else [name_parts[0], name_parts[-1]])).upper()

    budget_totals = Budget.objects.filter(
        user=user,
        month=today.month,
        year=today.year,
    ).aggregate(
        overall=Sum('amount', filter=Q(category__isnull=True)),
        categories=Sum('amount', filter=Q(category__isnull=False)),
    )
    monthly_budget = (
        budget_totals['overall']
        if budget_totals['overall'] is not None
        else budget_totals['categories']
    )

    month_start = date(today.year, today.month, 1)
    next_month_start = (
        date(today.year + 1, 1, 1)
        if today.month == 12
        else date(today.year, today.month + 1, 1)
    )
    monthly_expenses = Transaction.objects.filter(
        user=user,
        transaction_type=Transaction.EXPENSE,
        date__gte=month_start,
        date__lt=next_month_start,
    ).aggregate(total=Sum('amount'))['total'] or 0

    if monthly_budget:
        usage_percent = float(monthly_expenses / monthly_budget * 100)
        ring_progress = min(usage_percent, 100)
        if usage_percent > 100:
            ring_color = 'over'
        elif usage_percent >= 80:
            ring_color = 'warning'
        else:
            ring_color = 'healthy'
    else:
        usage_percent = 0
        ring_progress = 0
        ring_color = 'neutral'

    circumference = 117.81
    ring_offset = circumference * (1 - ring_progress / 100)

    profile_photo = getattr(getattr(user, 'account_preferences', None), 'profile_photo', None)
    profile_photo_url = safe_storage_url(profile_photo, request=request)

    return {
        'sidebar_profile_name': name,
        'sidebar_profile_initials': initials or user.get_username()[:1].upper(),
        'sidebar_profile_photo_url': profile_photo_url,
        'profile_photo_url': profile_photo_url,
        'sidebar_profile_month': today.strftime('%b %Y'),
        'sidebar_budget_ring_color': ring_color,
        'sidebar_budget_ring_offset': f'{ring_offset:.2f}',
        'sidebar_budget_usage_percent': round(usage_percent, 1),
    }
