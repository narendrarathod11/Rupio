from django.conf import settings
from django.db.models import Sum
from django.utils import timezone

from .models import Budget, Transaction


def sidebar_profile(request):
    user = request.user
    if not user.is_authenticated:
        return {}

    today = timezone.localdate()
    name = user.get_full_name().strip() or user.get_username()
    name_parts = name.split()
    initials = ''.join(part[0] for part in (name_parts[:1] if len(name_parts) < 2 else [name_parts[0], name_parts[-1]])).upper()

    monthly_budget = Budget.objects.filter(
        user=user,
        month=today.month,
        year=today.year,
        category__isnull=True,
    ).values_list('amount', flat=True).first()

    if monthly_budget is None:
        monthly_budget = Budget.objects.filter(
            user=user,
            month=today.month,
            year=today.year,
            category__isnull=False,
        ).aggregate(total=Sum('amount'))['total']

    monthly_expenses = Transaction.objects.filter(
        user=user,
        transaction_type=Transaction.EXPENSE,
        date__year=today.year,
        date__month=today.month,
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
    profile_photo_url = ''
    if profile_photo and (
        not settings.IS_VERCEL_PRODUCTION_DEPLOYMENT
        or settings.SUPABASE_STORAGE_CONFIGURED
    ):
        profile_photo_url = profile_photo.url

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
