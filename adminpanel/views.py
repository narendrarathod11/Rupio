import csv
from datetime import timedelta
from datetime import date as calendar_date
from decimal import Decimal

from django.conf import settings
from django.contrib import messages
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.paginator import Paginator
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate, TruncMonth
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.template.loader import render_to_string
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_POST

from tracker.category_icons import category_icon_picker_data
from tracker.models import AccountPreferences, Category, Transaction
from tracker.storage_utils import safe_storage_url
from .decorators import admin_required
from .forms import AdminLoginForm, AdminUserCreateForm, AdminUserForm, DefaultCategoryForm, UserFilterForm
from .models import AuditLog, DefaultCategory, PlatformSettings
from .services import record_event


def _admin_name(user):
    return user.get_full_name().strip() or user.get_username()


def _base_context(request, active):
    return {'active': active, 'admin_name': _admin_name(request.user), 'today': timezone.localdate()}


@admin_required()
def global_search(request):
    q = request.GET.get('q', '').strip()[:100]
    results = []
    if len(q) >= 2:
        for user in User.objects.filter(Q(username__icontains=q) | Q(email__icontains=q) | Q(first_name__icontains=q) | Q(last_name__icontains=q))[:5]:
            results.append({'label': _admin_name(user), 'detail': user.email or user.username, 'url': f'/control/users/{user.pk}/', 'kind': 'User'})
        for tx in Transaction.objects.filter(Q(title__icontains=q) | Q(user__username__icontains=q)).select_related('user')[:5]:
            results.append({'label': tx.title, 'detail': f'{tx.user.username} · {tx.date}', 'url': f'/control/transactions/{tx.pk}/', 'kind': 'Transaction'})
        if request.user.is_superuser:
            for event in AuditLog.objects.filter(Q(action__icontains=q) | Q(description__icontains=q))[:3]:
                results.append({'label': event.action, 'detail': event.created_at.strftime('%d %b %Y %H:%M'), 'url': '/control/logs/?q=' + q, 'kind': 'Log'})
    return JsonResponse({'results': results})


def login_view(request):
    if request.user.is_authenticated and (request.user.is_staff or request.user.is_superuser):
        return redirect('adminpanel:overview')
    ip = request.META.get('REMOTE_ADDR', 'unknown')
    key = f'admin-login:{ip}'
    blocked = cache.get(key, 0) >= 10
    form = AdminLoginForm(request=request, data=request.POST or None)
    if request.method == 'POST':
        if blocked:
            form.add_error(None, 'Too many sign-in attempts. Try again in 15 minutes.')
        elif form.is_valid():
            user = form.get_user()
            login(request, user)
            request.session.set_expiry(settings.ADMIN_SESSION_COOKIE_AGE)
            cache.delete(key)
            record_event(request, 'admin_login', 'Administrator signed in.', category='authentication')
            next_url = request.GET.get('next', '')
            if next_url and url_has_allowed_host_and_scheme(next_url, allowed_hosts={request.get_host()}, require_https=request.is_secure()):
                return redirect(next_url)
            return redirect('adminpanel:overview')
        else:
            cache.set(key, cache.get(key, 0) + 1, 900)
            # Failed attempts are retained as audit events without storing credentials.
            AuditLog.objects.create(actor=None, category='authentication', severity=AuditLog.WARNING,
                                    action='admin_login_failed', description='Failed administration sign-in attempt.', ip_address=ip)
    return render(request, 'adminpanel/login.html', {'form': form, 'blocked': blocked})


@require_POST
def logout_view(request):
    if request.user.is_authenticated and (request.user.is_staff or request.user.is_superuser):
        record_event(request, 'admin_logout', 'Administrator signed out.', category='authentication')
    logout(request)
    return redirect('adminpanel:login')


@admin_required()
def overview(request):
    now = timezone.localdate()
    start = now.replace(day=1)
    prior_end = start - timedelta(days=1)
    prior_start = prior_end.replace(day=1)
    users = User.objects.all()
    transactions = Transaction.objects.all()
    first_month_index = now.year * 12 + now.month - 1 - 5
    first_month = calendar_date(first_month_index // 12, first_month_index % 12 + 1, 1)
    user_stats = users.aggregate(
        total=Count('pk'),
        active=Count('pk', filter=Q(is_active=True)),
        inactive=Count('pk', filter=Q(is_active=False)),
        current=Count(
            'pk',
            filter=Q(date_joined__date__gte=start, date_joined__date__lte=now),
        ),
        previous=Count(
            'pk',
            filter=Q(
                date_joined__date__gte=prior_start,
                date_joined__date__lte=prior_end,
            ),
        ),
        before_registration_chart=Count(
            'pk', filter=Q(date_joined__date__lt=first_month)
        ),
    )
    transaction_stats = transactions.aggregate(
        total=Count('pk'),
        current=Count(
            'pk',
            filter=Q(created_at__date__gte=start, created_at__date__lte=now),
        ),
        previous=Count(
            'pk',
            filter=Q(
                created_at__date__gte=prior_start,
                created_at__date__lte=prior_end,
            ),
        ),
        monthly_income=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.INCOME,
                date__gte=start,
                date__lte=now,
            ),
        ),
        monthly_expenses=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__gte=start,
                date__lte=now,
            ),
        ),
        previous_income=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.INCOME,
                date__gte=prior_start,
                date__lte=prior_end,
            ),
        ),
        previous_expenses=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__gte=prior_start,
                date__lte=prior_end,
            ),
        ),
        income_total=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.INCOME,
                date__gte=calendar_date(2000, 1, 1),
                date__lte=now,
            ),
        ),
        expense_total=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__gte=calendar_date(2000, 1, 1),
                date__lte=now,
            ),
        ),
    )
    current_users = user_stats['current']
    previous_users = user_stats['previous']
    current_tx = transaction_stats['current']
    previous_tx = transaction_stats['previous']
    monthly_income = transaction_stats['monthly_income'] or Decimal('0')
    monthly_expenses = transaction_stats['monthly_expenses'] or Decimal('0')
    prev_income = transaction_stats['previous_income'] or Decimal('0')
    prev_expenses = transaction_stats['previous_expenses'] or Decimal('0')
    period = request.GET.get('period', '6m')
    graph_end = now
    if period == '7d':
        graph_start, bucket = now - timedelta(days=6), 'day'
    elif period == '30d':
        graph_start, bucket = now - timedelta(days=29), 'day'
    elif period == 'year':
        graph_start, bucket = now.replace(month=1, day=1), 'month'
    elif period == 'custom':
        graph_start = parse_date(request.GET.get('start', '')) or now.replace(day=1) - timedelta(days=160)
        graph_end = parse_date(request.GET.get('end', '')) or now
        graph_start, graph_end, bucket = min(graph_start, graph_end), max(graph_start, graph_end), 'day'
        if graph_end - graph_start > timedelta(days=366):
            bucket = 'month'
    else:
        period = '6m'
        graph_start, bucket = now.replace(day=1) - timedelta(days=160), 'month'
    truncator = TruncDate if bucket == 'day' else TruncMonth
    months = list(transactions.filter(date__gte=graph_start, date__lte=graph_end).annotate(month=truncator('date')).values('month').annotate(
        income=Sum('amount', filter=Q(transaction_type=Transaction.INCOME)),
        expenses=Sum('amount', filter=Q(transaction_type=Transaction.EXPENSE)),
    ).order_by('month'))
    chart_by_month = {row['month'].strftime('%Y-%m'): row for row in months}
    registration_rows = list(users.filter(date_joined__date__gte=first_month, date_joined__date__lte=now).annotate(month=TruncMonth('date_joined')).values('month').annotate(total=Count('id')).order_by('month'))
    registration_by_month = {row['month'].strftime('%Y-%m'): row['total'] for row in registration_rows}
    six_months = []
    for offset in range(5, -1, -1):
        month_index = now.year * 12 + now.month - 1 - offset
        month = calendar_date(month_index // 12, month_index % 12 + 1, 1)
        key = month.strftime('%Y-%m')
        row = chart_by_month.get(key, {})
        six_months.append({'label': month.strftime('%b'), 'income': float(row.get('income') or 0), 'expenses': float(row.get('expenses') or 0), 'net': float((row.get('income') or 0) - (row.get('expenses') or 0))})
    chart = six_months if period == '6m' else [{'label': row['month'].strftime('%b'), 'income': float(row['income'] or 0), 'expenses': float(row['expenses'] or 0), 'net': float((row['income'] or 0) - (row['expenses'] or 0))} for row in months]
    registrations = []
    running_user_total = user_stats['before_registration_chart']
    for offset in range(5, -1, -1):
        month_index = now.year * 12 + now.month - 1 - offset
        month = calendar_date(month_index // 12, month_index % 12 + 1, 1)
        running_user_total += registration_by_month.get(month.strftime('%Y-%m'), 0)
        registrations.append({'label': month.strftime('%b'), 'total': running_user_total,
                             'new': registration_by_month.get(month.strftime('%Y-%m'), 0)})
    recent_transactions = transactions.select_related('user__account_preferences', 'category').order_by('-created_at')[:8]
    recent_users = users.filter(is_staff=False, is_superuser=False).select_related('account_preferences').order_by('-date_joined')[:6]
    # The aggregate queries above already prove the database connection works.
    db_ok = True
    context = _base_context(request, 'overview')
    income_total = transaction_stats['income_total'] or Decimal('0')
    expense_total = transaction_stats['expense_total'] or Decimal('0')
    context.update({'total_users': user_stats['total'], 'new_users': current_users, 'users_growth': _growth(current_users, previous_users),
                    'total_transactions': transaction_stats['total'], 'new_transactions': current_tx, 'transactions_growth': _growth(current_tx, previous_tx),
                    'income_total': income_total,
                    'expense_total': expense_total,
                    'income_total_display': format(income_total, ',.2f'),
                    'expense_total_display': format(expense_total, ',.2f'),
                    'monthly_income_display': format(monthly_income, ',.2f'), 'monthly_expenses_display': format(monthly_expenses, ',.2f'),
                    'monthly_income': monthly_income, 'monthly_expenses': monthly_expenses,
                    'income_growth': _growth(monthly_income, prev_income), 'expense_growth': _growth(monthly_expenses, prev_expenses),
                    'chart_data': chart, 'registration_data': registrations,
                    'active_user_count': user_stats['active'], 'inactive_user_count': user_stats['inactive'],
                    'period': period, 'graph_start': graph_start, 'graph_end': graph_end,
                    'recent_transactions': recent_transactions, 'recent_users': recent_users, 'db_ok': db_ok,
                    'environment': 'Development' if __import__('django.conf').conf.settings.DEBUG else 'Production',
                    'recent_errors': AuditLog.objects.filter(severity=AuditLog.ERROR).count()})
    return render(request, 'adminpanel/overview.html', context)


def _growth(current, previous):
    if not previous:
        return None if not current else 100
    return round((float(current - previous) / float(previous)) * 100, 1)


def _render_users_page(request, user_form=None, user_form_mode='add', edit_target=None):
    form = UserFilterForm(request.GET or None)
    qs = User.objects.select_related('account_preferences').filter(is_superuser=False).order_by('-date_joined')
    if form.is_valid():
        q = form.cleaned_data.get('q')
        if q:
            qs = qs.filter(Q(username__icontains=q) | Q(email__icontains=q) | Q(first_name__icontains=q) | Q(last_name__icontains=q))
        if form.cleaned_data.get('status'):
            qs = qs.filter(is_active=form.cleaned_data['status'] == 'active')
        role = form.cleaned_data.get('role')
        if role == 'user': qs = qs.filter(is_staff=False, is_superuser=False)
        elif role == 'staff': qs = qs.filter(is_staff=True, is_superuser=False)
        if form.cleaned_data.get('joined_from'): qs = qs.filter(date_joined__date__gte=form.cleaned_data['joined_from'])
        if form.cleaned_data.get('joined_to'): qs = qs.filter(date_joined__date__lte=form.cleaned_data['joined_to'])
    if request.GET.get('export') == 'csv':
        response = _csv_response('rupio-users.csv', ['ID', 'Username', 'Full name', 'Email', 'Joined', 'Active', 'Role'])
        writer = csv.writer(response)
        for u in qs.iterator(): writer.writerow([u.pk, _safe_csv(u.username), _safe_csv(_admin_name(u)), _safe_csv(u.email), u.date_joined.isoformat(), u.is_active, _role(u)])
        record_event(request, 'users_exported', 'Administrator exported filtered user records.', category='user_management')
        return response
    paginator = Paginator(qs, 25)
    page = paginator.get_page(request.GET.get('page'))
    for user in page.object_list:
        preferences = getattr(user, 'account_preferences', None)
        user.profile_photo_url = safe_storage_url(
            getattr(preferences, 'profile_photo', None),
            purpose='admin profile image',
            request=request,
        )
    if edit_target is not None:
        preferences = getattr(edit_target, 'account_preferences', None)
        edit_target.profile_photo_url = safe_storage_url(
            getattr(preferences, 'profile_photo', None),
            purpose='admin profile image',
            request=request,
        )
    today = timezone.localdate()
    ctx = _base_context(request, 'users')
    registered_users = User.objects.filter(is_superuser=False)
    user_stats = registered_users.aggregate(
        total=Count('pk'),
        active=Count('pk', filter=Q(is_active=True)),
        new=Count('pk', filter=Q(date_joined__date__gte=today.replace(day=1))),
        admins=Count('pk', filter=Q(is_staff=True)),
    )
    ctx.update({'users': page, 'filter_form': form, 'total_users': user_stats['total'], 'active_users': user_stats['active'],
                'new_users': user_stats['new'], 'admin_users': user_stats['admins'],
                'user_form': user_form or (AdminUserCreateForm() if request.user.is_superuser else None),
                'user_form_mode': user_form_mode, 'edit_target': edit_target,
                'user_form_open': bool(user_form is not None or (request.user.is_superuser and request.GET.get('add') == '1'))})
    return render(request, 'adminpanel/users.html', ctx)


def _user_form_modal_html(request, form, mode='add', target=None):
    if target is not None:
        preferences = getattr(target, 'account_preferences', None)
        target.profile_photo_url = safe_storage_url(
            getattr(preferences, 'profile_photo', None),
            purpose='admin profile image',
            request=request,
        )
    return render_to_string('adminpanel/user_form_modal.html', {
        'user_form': form,
        'user_form_mode': mode,
        'edit_target': target,
        'user_form_open': True,
    }, request=request)


@admin_required()
def users_view(request):
    return _render_users_page(request)


@admin_required(superuser=True)
@require_POST
def user_create(request):
    form = AdminUserCreateForm(request.POST)
    if form.is_valid():
        user = form.save()
        from tracker.views import create_default_categories
        create_default_categories(user)
        preferences = user.account_preferences
        preferences.preferred_currency = PlatformSettings.current().default_currency
        preferences.save(update_fields=['preferred_currency'])
        record_event(request, 'user_created', f'Created account {user.username} (ID {user.pk}).', category='user_management', obj=user)
        message = f'Account for {user.username} created.'
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return JsonResponse({'success': True, 'message': message})
        messages.success(request, message)
        return redirect('adminpanel:users')
    if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
        return JsonResponse({'success': False, 'html': _user_form_modal_html(request, form)}, status=400)
    return _render_users_page(request, user_form=form)


def _role(user):
    return 'Superuser' if user.is_superuser else ('Staff' if user.is_staff else 'User')


@admin_required()
def user_detail(request, user_id):
    target = get_object_or_404(User.objects.select_related('account_preferences'), pk=user_id)
    txs = Transaction.objects.filter(user=target).select_related('category').order_by('-date', '-created_at')
    summary = txs.aggregate(income=Sum('amount', filter=Q(transaction_type=Transaction.INCOME)), expenses=Sum('amount', filter=Q(transaction_type=Transaction.EXPENSE)), count=Count('id'))
    ctx = _base_context(request, 'users')
    ctx.update({'target': target, 'role': _role(target), 'phone': getattr(getattr(target, 'account_preferences', None), 'phone', ''),
                'summary': summary, 'balance': (summary['income'] or 0) - (summary['expenses'] or 0),
                'currency': getattr(getattr(target, 'account_preferences', None), 'preferred_currency', 'INR'),
                'transactions': Paginator(txs, 20).get_page(request.GET.get('page'))})
    return render(request, 'adminpanel/user_detail.html', ctx)


@admin_required(superuser=True)
def user_edit(request, user_id):
    target = get_object_or_404(User.objects.select_related('account_preferences'), pk=user_id)
    form = AdminUserForm(request.POST or None, instance=target)
    is_ajax = request.headers.get('X-Requested-With') == 'XMLHttpRequest'
    if request.method == 'GET' and is_ajax:
        return JsonResponse({'success': True, 'html': _user_form_modal_html(request, form, 'edit', target)})
    if request.method == 'POST' and form.is_valid():
        if target.pk == request.user.pk and not form.cleaned_data['is_active']:
            form.add_error('is_active', 'You cannot deactivate your own administrator account.')
            if is_ajax:
                return JsonResponse({'success': False, 'html': _user_form_modal_html(request, form, 'edit', target)}, status=400)
            return _render_users_page(request, user_form=form, user_form_mode='edit', edit_target=target)
        changed = list(form.changed_data)
        form.save()
        record_event(request, 'user_updated', f'Updated account {target.username} (ID {target.pk}).', category='user_management', obj=target, metadata={'changed_fields': changed})
        message = 'User account updated.'
        if is_ajax:
            return JsonResponse({'success': True, 'message': message})
        messages.success(request, message)
        return redirect('adminpanel:user_detail', user_id=target.pk)
    if is_ajax:
        return JsonResponse({'success': False, 'html': _user_form_modal_html(request, form, 'edit', target)}, status=400)
    return _render_users_page(request, user_form=form, user_form_mode='edit', edit_target=target)


@admin_required(superuser=True)
@require_POST
def user_action(request, user_id):
    target = get_object_or_404(User, pk=user_id)
    action = request.POST.get('action')
    if target.pk == request.user.pk and action in {'deactivate', 'delete'}:
        return JsonResponse({'success': False, 'message': 'You cannot deactivate or delete your own account.'}, status=400)
    if target.is_superuser and not request.user.is_superuser:
        return JsonResponse({'success': False, 'message': 'Only a superuser can manage a superuser account.'}, status=403)
    if action == 'delete':
        if not request.user.is_superuser:
            return JsonResponse({'success': False, 'message': 'Only a superuser can delete accounts.'}, status=403)
        name, pk = _admin_name(target), target.pk
        target.delete()
        record_event(request, 'user_deleted', f'Deleted account {name} (ID {pk}).', category='user_management')
        return JsonResponse({'success': True, 'redirect_url': '/control/users/'})
    if action in {'activate', 'deactivate'}:
        target.is_active = action == 'activate'
        target.save(update_fields=['is_active'])
        record_event(request, f'user_{action}d', f'{action.title()}d account {_admin_name(target)} (ID {target.pk}).', category='user_management', obj=target)
        return JsonResponse({'success': True, 'active': target.is_active, 'message': f'Account {action}d.'})
    return JsonResponse({'success': False, 'message': 'Unknown action.'}, status=400)


@admin_required()
def transactions_view(request):
    currency_symbols = {'INR': '₹', 'USD': '$', 'EUR': '€', 'GBP': '£', 'JPY': '¥', 'AUD': 'A$'}
    all_txs = Transaction.objects.filter(user__is_superuser=False)
    qs = all_txs.select_related('user__account_preferences', 'category')
    q = request.GET.get('q', '').strip()
    if q: qs = qs.filter(Q(title__icontains=q) | Q(user__username__icontains=q) | Q(user__email__icontains=q))
    for key, lookup in [('type', 'transaction_type'), ('payment', 'payment_method')]:
        if request.GET.get(key): qs = qs.filter(**{lookup: request.GET[key]})
    for key, field in [('user', 'user_id'), ('category', 'category_id')]:
        try:
            value = int(request.GET.get(key, ''))
            if value > 0: qs = qs.filter(**{field: value})
        except ValueError:
            pass
    for key, lookup in [('from', 'date__gte'), ('to', 'date__lte')]:
        parsed = parse_date(request.GET.get(key, ''))
        if parsed: qs = qs.filter(**{lookup: parsed})
    qs = qs.order_by('-date', '-created_at')
    if request.GET.get('export') == 'csv':
        response = _csv_response('rupio-transactions.csv', ['ID', 'Username', 'Email', 'Account Currency', 'Title', 'Category', 'Payment', 'Date', 'Type', 'Amount', 'Created'])
        writer = csv.writer(response)
        for tx in qs.iterator(): writer.writerow([tx.pk, _safe_csv(tx.user.username), _safe_csv(tx.user.email), getattr(getattr(tx.user, 'account_preferences', None), 'preferred_currency', 'INR'), _safe_csv(tx.title), _safe_csv(tx.category.name), tx.get_payment_method_display(), tx.date.isoformat(), tx.transaction_type, str(tx.amount), tx.created_at.isoformat()])
        record_event(request, 'transactions_exported', 'Administrator exported filtered transactions.', category='transaction')
        return response
    page = Paginator(qs, 25).get_page(request.GET.get('page'))
    all_summary = all_txs.aggregate(
        income=Sum('amount', filter=Q(transaction_type=Transaction.INCOME)),
        expenses=Sum('amount', filter=Q(transaction_type=Transaction.EXPENSE)),
        count=Count('pk'),
    )
    all_income = all_summary['income'] or Decimal(0)
    all_expenses = all_summary['expenses'] or Decimal(0)
    currency_codes = {code or 'INR' for code in all_txs.values_list('user__account_preferences__preferred_currency', flat=True).distinct()}
    summary_currency = next(iter(currency_codes)) if len(currency_codes) == 1 else (PlatformSettings.current().default_currency if not currency_codes else None)
    for tx in page.object_list:
        currency_code = getattr(getattr(tx.user, 'account_preferences', None), 'preferred_currency', 'INR') or 'INR'
        tx.currency_symbol = currency_symbols.get(currency_code, f'{currency_code} ')
    filter_from = parse_date(request.GET.get('from', ''))
    filter_to = parse_date(request.GET.get('to', ''))
    ctx = _base_context(request, 'transactions')
    ctx.update({'transactions': page, 'record_count': all_summary['count'], 'income_total': all_income, 'expense_total': all_expenses,
                'net_total': all_income-all_expenses, 'income_total_display': format(all_income, ',.2f'), 'expense_total_display': format(all_expenses, ',.2f'),
                'net_total_display': format(all_income-all_expenses, ',.2f'), 'summary_currency': summary_currency,
                'summary_currency_symbol': currency_symbols.get(summary_currency, f'{summary_currency} ') if summary_currency else '',
                'users': User.objects.filter(is_superuser=False).order_by('username'), 'categories': Category.objects.filter(user__is_superuser=False).select_related('user').order_by('name'),
                'payment_choices': Transaction.PAYMENT_METHOD_CHOICES, 'transaction_types': Transaction.TRANSACTION_TYPE_CHOICES,
                'filter_from': filter_from, 'filter_to': filter_to})
    return render(request, 'adminpanel/transactions.html', ctx)


@admin_required()
def transaction_detail(request, transaction_id):
    tx = get_object_or_404(Transaction.objects.filter(user__is_superuser=False).select_related('user__account_preferences', 'category'), pk=transaction_id)
    currency = getattr(getattr(tx.user, 'account_preferences', None), 'preferred_currency', 'INR')
    return render(request, 'adminpanel/transaction_detail.html', {**_base_context(request, 'transactions'), 'tx': tx, 'currency': currency})


@admin_required(superuser=True)
def categories_view(request):
    edit = get_object_or_404(DefaultCategory, pk=request.GET['edit']) if request.GET.get('edit') else None
    form = DefaultCategoryForm(request.POST or None, instance=edit)
    if request.method == 'POST' and request.POST.get('action') == 'save_category' and form.is_valid():
        item = form.save()
        record_event(request, 'default_category_saved', f'Saved platform default category {item.name}.', category='category', obj=item)
        messages.success(request, 'Default category saved.')
        return redirect('adminpanel:categories')
    categories = DefaultCategory.objects.annotate(usage=Count('id'))
    # Usage is a real count of personal categories with the same name and type.
    usage_map = {(row['name'].casefold(), row['category_type']): row['n'] for row in Category.objects.values('name', 'category_type').annotate(n=Count('id'))}
    for item in categories: item.usage_count = usage_map.get((item.name.casefold(), item.category_type), 0)
    ctx = _base_context(request, 'categories')
    ctx.update({'categories': categories, 'category_sections': [('Income categories', [item for item in categories if item.category_type == 'income']), ('Expense categories', [item for item in categories if item.category_type == 'expense'])], 'form': form, 'category_icon_data': category_icon_picker_data(), 'editing': edit, 'income_count': DefaultCategory.objects.filter(category_type='income').count(),
                'expense_count': DefaultCategory.objects.filter(category_type='expense').count(), 'usage_total': sum(x.usage_count for x in categories)})
    return render(request, 'adminpanel/categories.html', ctx)


@admin_required(superuser=True)
@require_POST
def category_action(request, category_id):
    item = get_object_or_404(DefaultCategory, pk=category_id)
    if request.POST.get('action') == 'toggle':
        item.is_active = not item.is_active
        item.save(update_fields=['is_active'])
        message = 'Default category status updated.'
    elif request.POST.get('action') == 'delete':
        name = item.name
        item.delete()
        message = 'Default category deleted.'
        record_event(request, 'default_category_deleted', f'Deleted platform default category {name}.', category='category')
        return JsonResponse({'success': True, 'message': message})
    else:
        return JsonResponse({'success': False, 'message': 'Unknown action.'}, status=400)
    record_event(request, 'default_category_changed', f'Changed platform default category {item.name}.', category='category', obj=item)
    return JsonResponse({'success': True, 'active': item.is_active, 'message': message})


@admin_required(superuser=True)
def logs_view(request):
    qs = AuditLog.objects.select_related('actor').all()
    if request.GET.get('category'): qs = qs.filter(category=request.GET['category'])
    if request.GET.get('severity'): qs = qs.filter(severity=request.GET['severity'])
    if request.GET.get('user'): qs = qs.filter(actor_id=request.GET['user'])
    if request.GET.get('q'):
        q = request.GET['q'].strip()
        qs = qs.filter(Q(action__icontains=q) | Q(description__icontains=q) | Q(object_type__icontains=q))
    filter_from = parse_date(request.GET.get('from', ''))
    filter_to = parse_date(request.GET.get('to', ''))
    if filter_from: qs = qs.filter(created_at__date__gte=filter_from)
    if filter_to: qs = qs.filter(created_at__date__lte=filter_to)
    ctx = _base_context(request, 'logs')
    ctx.update({'logs': Paginator(qs, 50).get_page(request.GET.get('page')), 'total_events': AuditLog.objects.count(),
                'error_events': AuditLog.objects.filter(severity=AuditLog.ERROR).count(), 'warning_events': AuditLog.objects.filter(severity=AuditLog.WARNING).count(),
                  'admin_actions': AuditLog.objects.exclude(category='authentication').count(), 'users': User.objects.order_by('username'),
                  'filter_from': filter_from, 'filter_to': filter_to})
    return render(request, 'adminpanel/logs.html', ctx)


@admin_required(superuser=True)
def log_detail(request, log_id):
    event = get_object_or_404(AuditLog.objects.select_related('actor'), pk=log_id)
    ctx = _base_context(request, 'logs')
    ctx['event'] = event
    return render(request, 'adminpanel/log_detail.html', ctx)


def _csv_response(filename, headers):
    response = HttpResponse(content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    response.write('\ufeff')
    csv.writer(response).writerow(headers)
    return response


def _safe_csv(value):
    value = str(value or '')
    return "'" + value if value.startswith(('=', '+', '-', '@', '\t', '\r')) else value
