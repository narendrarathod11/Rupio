import calendar
import csv
import logging
from datetime import date, timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib import messages
from django.contrib.auth import SESSION_KEY, login, logout, update_session_auth_hash
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import PasswordChangeForm
from django.contrib.sessions.models import Session
from django.core.paginator import Paginator
from django.db.models import Count, Q, Sum
from django.db.models.functions import ExtractMonth, ExtractYear
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.views.decorators.http import require_POST

from .category_icons import category_icon_classes
from .forms import BudgetForm, CategoryForm, EmailAuthenticationForm, MONTH_CHOICES, ProfileForm, RegisterForm, TransactionForm
from .models import AccountPreferences, Budget, Category, Transaction
from .storage_utils import MEDIA_STORAGE_ERRORS

logger = logging.getLogger(__name__)


def _set_login_session_expiry(request, user):
    session_age = (
        settings.ADMIN_SESSION_COOKIE_AGE
        if user.is_staff or user.is_superuser
        else settings.SESSION_COOKIE_AGE
    )
    request.session.set_expiry(session_age)

DEFAULT_EXPENSE_CATEGORIES = [
    'Food',
    'Shopping',
    'Transportation',
    'Entertainment',
    'Bills',
    'Healthcare',
    'Education',
    'Other',
]

DEFAULT_INCOME_CATEGORIES = [
    'Salary',
    'Freelancing',
    'Business',
    'Investment',
    'Other',
]

BUDGET_NEAR_LIMIT_PERCENT = 75
BUDGET_EXCEEDED_PERCENT = 100
TRANSACTION_UNDO_SECONDS = 8


def is_ajax_request(request):
    return request.headers.get('X-Requested-With') in {
        'Rupio-AJAX',
        'Rupio-Modal',
        'Rupio-Page-Form',
        'XMLHttpRequest',
    }


def ajax_form_errors(form, message='Please correct the errors below.'):
    errors = {
        field: [error['message'] for error in field_errors]
        for field, field_errors in form.errors.get_json_data().items()
    }
    return JsonResponse(
        {'success': False, 'message': message, 'errors': errors},
        status=400,
    )


def ajax_success(message, data=None, redirect_url=None):
    return JsonResponse({
        'success': True,
        'message': message,
        'data': data or {},
        'redirect_url': redirect_url,
    })


def create_default_categories(user):
    from adminpanel.models import DefaultCategory

    catalog = list(DefaultCategory.objects.all())
    defaults = [category for category in catalog if category.is_active]
    if not catalog:
        defaults = [
            *[type('SeedCategory', (), {'name': name, 'category_type': Category.EXPENSE})() for name in DEFAULT_EXPENSE_CATEGORIES],
            *[type('SeedCategory', (), {'name': name, 'category_type': Category.INCOME})() for name in DEFAULT_INCOME_CATEGORIES],
        ]
    existing = {
        (name.casefold(), category_type)
        for name, category_type in Category.objects.filter(user=user).values_list('name', 'category_type')
    }
    missing = [
        Category(
            user=user,
            name=default.name,
            category_type=default.category_type,
        )
        for default in defaults
        if (default.name.casefold(), default.category_type) not in existing
    ]
    if missing:
        Category.objects.bulk_create(missing, ignore_conflicts=True)


def _month_date_bounds(year, month):
    """Return a half-open date range that can use a normal date index."""
    start = date(year, month, 1)
    if month == 12:
        return start, date(year + 1, 1, 1)
    return start, date(year, month + 1, 1)


def apply_bootstrap_classes(form):
    for field in form.fields.values():
        field.widget.attrs['class'] = 'form-control'


def format_inr(amount):
    if amount < 0:
        return f'-₹{abs(amount):,.2f}'
    return f'₹{amount:,.2f}'


def format_inr_indian(amount, include_decimals=True):
    """Format a numeric amount in Indian Rupee grouping (e.g. ₹1,58,000)."""
    if amount is None:
        amount = Decimal('0.00')
    value = Decimal(amount).quantize(Decimal('0.01'))
    sign = '-' if value < 0 else ''
    abs_str = f'{abs(value):.2f}'
    int_part, dec_part = abs_str.split('.')

    if len(int_part) > 3:
        last_three = int_part[-3:]
        rest = int_part[:-3]
        groups = []
        while rest:
            groups.append(rest[-2:])
            rest = rest[:-2]
        grouped_int = ','.join(reversed(groups)) + ',' + last_three
    else:
        grouped_int = int_part

    if not include_decimals and dec_part == '00':
        return f'{sign}₹{grouped_int}'
    return f'{sign}₹{grouped_int}.{dec_part}'


def split_inr_display(amount):
    """Return currency and numeric pieces for typographic KPI rendering."""
    formatted = format_inr_indian(amount, include_decimals=False)
    return split_formatted_inr_display(formatted)


def split_formatted_inr_display(formatted):
    """Separate the sign and rupee symbol from a preformatted amount."""
    is_negative = formatted.startswith('-₹')
    return {
        'sign': '−' if is_negative else '',
        'amount': formatted[2:] if is_negative else formatted[1:],
    }


def get_category_icon_key(category_name):
    """Map a category name to a lightweight monochrome icon identifier."""
    name = (category_name or '').strip().lower()
    mapping = [
        (('housing', 'rent', 'home', 'mortgage'), 'home'),
        (('food', 'dining', 'coffee', 'restaurant', 'grocer'), 'coffee'),
        (('transport', 'travel', 'fuel', 'cab', 'commute', 'auto'), 'car'),
        (('bill', 'utilit', 'electric', 'water', 'gas', 'internet', 'wifi', 'phone'), 'zap'),
        (('shop', 'cloth', 'apparel', 'retail'), 'bag'),
        (('health', 'medical', 'pharma', 'doctor', 'fitness'), 'heart'),
        (('entertain', 'movie', 'music', 'game', 'stream'), 'film'),
        (('educat', 'book', 'course', 'tuition'), 'book'),
        (('software', 'cloud', 'subscri', 'saas'), 'cloud'),
    ]
    for keywords, key in mapping:
        if any(word in name for word in keywords):
            return key
    return 'receipt'


def _compute_kpi_delta(current_val, previous_val, lower_is_better=True):
    """Compute percentage comparison against the previous period."""
    if previous_val is None or previous_val <= 0:
        return {
            'has_comparison': False,
            'pct_display': '0%',
            'direction': 'neutral',
            'tone': 'neutral',
        }
    diff = current_val - previous_val
    pct = round(float((diff / previous_val) * 100), 1)
    if pct == 0:
        return {
            'has_comparison': True,
            'pct_display': '0.0%',
            'direction': 'flat',
            'tone': 'neutral',
        }
    is_up = pct > 0
    is_good = (not is_up) if lower_is_better else is_up
    return {
        'has_comparison': True,
        'pct_display': f'{abs(pct):.1f}%',
        'direction': 'up' if is_up else 'down',
        'tone': 'positive' if is_good else 'warning',
    }


def calculate_budget_metrics(budget_amount, spent_amount):
    remaining = budget_amount - spent_amount
    exceeded_amount = spent_amount - budget_amount if spent_amount > budget_amount else Decimal('0.00')

    if budget_amount > 0:
        percentage = round(float((spent_amount / budget_amount) * 100), 1)
    else:
        percentage = 0.0

    progress_width = min(percentage, 100.0)

    if percentage > BUDGET_EXCEEDED_PERCENT:
        status = 'exceeded'
        status_label = 'Exceeded'
        status_message = 'You have exceeded your budget.'
        bar_class = 'bg-danger'
        badge_class = 'badge-expense'
    elif percentage >= BUDGET_NEAR_LIMIT_PERCENT:
        status = 'near_limit'
        status_label = 'Near Limit'
        status_message = 'You have used most of your budget.'
        bar_class = 'bg-warning'
        badge_class = 'badge-warning-soft'
    else:
        status = 'normal'
        status_label = 'Within Budget'
        status_message = 'You are within your budget.'
        bar_class = 'bg-primary'
        badge_class = 'badge-income'

    return {
        'remaining': remaining,
        'exceeded_amount': exceeded_amount,
        'is_exceeded': spent_amount > budget_amount,
        'percentage': percentage,
        'progress_width': progress_width,
        'status': status,
        'status_label': status_label,
        'status_message': status_message,
        'bar_class': bar_class,
        'badge_class': badge_class,
    }


def get_filtered_report_transactions(request, validate_range=False):
    transactions = (
        Transaction.objects.filter(user=request.user)
        .select_related('category')
        .order_by('-date', '-created_at')
    )

    start_date = request.GET.get('start_date', '').strip()
    end_date = request.GET.get('end_date', '').strip()
    transaction_type = request.GET.get('transaction_type', '').strip()
    category_id = request.GET.get('category', '').strip()
    raw_month = request.GET.get('month', '').strip()
    raw_year = request.GET.get('year', '').strip()

    parsed_start = parse_date(start_date) if start_date else None
    parsed_end = parse_date(end_date) if end_date else None

    if start_date and not parsed_start:
        if validate_range:
            messages.error(request, 'Invalid start date format.')
        start_date = ''

    if end_date and not parsed_end:
        if validate_range:
            messages.error(request, 'Invalid end date format.')
        end_date = ''

    if parsed_start and parsed_end and parsed_start > parsed_end:
        if validate_range:
            messages.error(request, 'Start date cannot be later than end date.')
        transactions = transactions.none()
    else:
        if parsed_start:
            transactions = transactions.filter(date__gte=parsed_start)
        if parsed_end:
            transactions = transactions.filter(date__lte=parsed_end)

    if transaction_type in (Transaction.INCOME, Transaction.EXPENSE):
        transactions = transactions.filter(transaction_type=transaction_type)
    else:
        transaction_type = ''

    selected_category = ''
    if category_id.isdigit():
        if Category.objects.filter(pk=int(category_id), user=request.user).exists():
            selected_category = category_id
            transactions = transactions.filter(
                category_id=int(category_id),
                category__user=request.user,
            )

    selected_month = ''
    if raw_month.isdigit() and 1 <= int(raw_month) <= 12:
        selected_month = int(raw_month)

    selected_year = ''
    if raw_year.isdigit() and 2000 <= int(raw_year) <= 2100:
        selected_year = int(raw_year)
        transactions = transactions.filter(
            date__gte=date(selected_year, 1, 1),
            date__lt=date(selected_year + 1, 1, 1),
        )
    if selected_month and selected_year:
        month_start, next_month_start = _month_date_bounds(
            selected_year,
            selected_month,
        )
        transactions = transactions.filter(date__gte=month_start, date__lt=next_month_start)
    elif selected_month:
        transactions = transactions.filter(date__month=selected_month)

    filter_data = {
        'start_date': start_date,
        'end_date': end_date,
        'selected_type': transaction_type,
        'selected_category': selected_category,
        'selected_month': selected_month,
        'selected_year': selected_year,
    }
    return transactions, filter_data


@login_required
def dashboard_view(request):
    today = timezone.localdate()
    user_transactions = Transaction.objects.filter(user=request.user)
    current_month_start, next_month_start = _month_date_bounds(today.year, today.month)
    prev_month_end = current_month_start - timedelta(days=1)
    prev_month_start, prev_month_next_start = _month_date_bounds(
        prev_month_end.year,
        prev_month_end.month,
    )

    totals = user_transactions.aggregate(
        total_income=Sum(
            'amount', filter=Q(transaction_type=Transaction.INCOME)
        ),
        total_expenses=Sum(
            'amount', filter=Q(transaction_type=Transaction.EXPENSE)
        ),
        current_month_expenses=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__gte=current_month_start,
                date__lt=next_month_start,
            ),
        ),
        prev_month_expenses=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__gte=prev_month_start,
                date__lt=prev_month_next_start,
            ),
        ),
    )
    total_income = totals['total_income'] or Decimal('0.00')
    total_expenses = totals['total_expenses'] or Decimal('0.00')
    available_balance = total_income - total_expenses
    current_month_expenses = totals['current_month_expenses'] or Decimal('0.00')
    prev_month_expenses = totals['prev_month_expenses'] or Decimal('0.00')

    recent_expense_qs = (
        user_transactions.filter(transaction_type=Transaction.EXPENSE)
        .select_related('category')
        .order_by('-date', '-created_at')[:5]
    )
    recent_expenses = [
        {
            'title': tx.title,
            'category_name': tx.category.name,
            'icon_key': get_category_icon_key(tx.category.name),
            'date': tx.date,
            'amount_display': f'-{format_inr_indian(tx.amount, include_decimals=True)}',
        }
        for tx in recent_expense_qs
    ]

    month_names = [
        'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ]
    monthly_income = [0.0] * 12
    monthly_expense = [0.0] * 12

    yearly_totals = (
        user_transactions.filter(
            date__gte=date(today.year, 1, 1),
            date__lt=date(today.year + 1, 1, 1),
        )
        .order_by()
        .annotate(month=ExtractMonth('date'))
        .values('month', 'transaction_type')
        .annotate(total=Sum('amount'))
    )

    for entry in yearly_totals:
        month_index = entry['month'] - 1
        amount_value = float(entry['total'] or 0)
        if entry['transaction_type'] == Transaction.INCOME:
            monthly_income[month_index] += amount_value
        elif entry['transaction_type'] == Transaction.EXPENSE:
            monthly_expense[month_index] += amount_value

    category_rows = (
        user_transactions.filter(transaction_type=Transaction.EXPENSE)
        .order_by()
        .values('category_id', 'category__name')
        .annotate(
            total=Sum('amount'),
            month_total=Sum(
                'amount',
                filter=Q(date__gte=current_month_start, date__lt=next_month_start),
            ),
        )
        .order_by('-total')
    )
    current_month_cat_spending = {
        row['category_id']: row['month_total'] or Decimal('0.00')
        for row in category_rows
    }
    category_labels = [row['category__name'] for row in category_rows]
    category_amounts = [float(row['total'] or 0) for row in category_rows]

    period_budgets = list(
        Budget.objects.filter(user=request.user)
        .filter(
            Q(month=today.month, year=today.year)
            | Q(month=prev_month_end.month, year=prev_month_end.year)
        )
        .select_related('category')
    )
    current_budgets = [
        budget for budget in period_budgets
        if budget.month == today.month and budget.year == today.year
    ]
    previous_budgets = [
        budget for budget in period_budgets
        if budget.month == prev_month_end.month and budget.year == prev_month_end.year
    ]
    current_overall_budget = next(
        (budget for budget in current_budgets if budget.category_id is None), None
    )
    prev_overall_budget = next(
        (budget for budget in previous_budgets if budget.category_id is None), None
    )

    monthly_budget_overview = None
    if current_overall_budget:
        metrics = calculate_budget_metrics(current_overall_budget.amount, current_month_expenses)
        monthly_budget_overview = {
            'budget_display': format_inr(current_overall_budget.amount),
            'spent_display': format_inr(current_month_expenses),
            'remaining_display': format_inr(metrics['remaining']),
            'exceeded_display': format_inr(metrics['exceeded_amount']),
            **metrics,
        }

    # Category-wise budget breakdown for current month
    category_budgets_qs = sorted(
        (budget for budget in current_budgets if budget.category_id is not None),
        key=lambda budget: budget.category.name,
    )

    budget_breakdown = []
    total_category_budget_amount = Decimal('0.00')
    for cat_budget in category_budgets_qs:
        total_category_budget_amount += cat_budget.amount
        spent = current_month_cat_spending.get(cat_budget.category_id, Decimal('0.00'))
        cat_metrics = calculate_budget_metrics(cat_budget.amount, spent)
        budget_breakdown.append({
            'category_name': cat_budget.category.name,
            'icon_key': get_category_icon_key(cat_budget.category.name),
            'percentage': round(cat_metrics['percentage']),
            'progress_width': cat_metrics['progress_width'],
            'spent_display': format_inr_indian(spent, include_decimals=False),
            'budget_display': format_inr_indian(cat_budget.amount, include_decimals=False),
            'is_exceeded': cat_metrics['is_exceeded'],
        })

    # Remaining budget KPI (prefer overall monthly budget; fall back to sum of category budgets)
    active_budget_total = None
    if current_overall_budget:
        active_budget_total = current_overall_budget.amount
    elif total_category_budget_amount > 0:
        active_budget_total = total_category_budget_amount

    remaining_budget = (
        active_budget_total - current_month_expenses
        if active_budget_total is not None
        else Decimal('0.00')
    )

    prev_budget_total = prev_overall_budget.amount if prev_overall_budget else None
    if prev_budget_total is None:
        prev_cat_sum = sum(
            (
                budget.amount for budget in previous_budgets
                if budget.category_id is not None
            ),
            Decimal('0.00'),
        )
        if prev_cat_sum and prev_cat_sum > 0:
            prev_budget_total = prev_cat_sum

    prev_remaining_budget = (
        prev_budget_total - prev_month_expenses
        if prev_budget_total is not None
        else None
    )

    days_elapsed = max(1, today.day)
    daily_average = (current_month_expenses / Decimal(days_elapsed)).quantize(Decimal('0.01'))
    prev_month_days = calendar.monthrange(prev_month_end.year, prev_month_end.month)[1]
    prev_daily_average = (
        (prev_month_expenses / Decimal(prev_month_days)).quantize(Decimal('0.01'))
        if prev_month_expenses > 0
        else Decimal('0.00')
    )

    overview_kpis = {
        'total_spent_display': format_inr_indian(current_month_expenses, include_decimals=False),
        'total_spent_parts': split_inr_display(current_month_expenses),
        'spent_delta': _compute_kpi_delta(current_month_expenses, prev_month_expenses, lower_is_better=True),
        'has_budget': active_budget_total is not None,
        'remaining_budget_display': format_inr_indian(remaining_budget, include_decimals=False),
        'remaining_budget_parts': split_inr_display(remaining_budget),
        'remaining_is_negative': remaining_budget < 0,
        'budget_delta': _compute_kpi_delta(remaining_budget, prev_remaining_budget, lower_is_better=False),
        'daily_avg_display': format_inr_indian(daily_average, include_decimals=False),
        'daily_avg_parts': split_inr_display(daily_average),
        'daily_delta': _compute_kpi_delta(daily_average, prev_daily_average, lower_is_better=True),
    }

    # Payment methods breakdown across recorded expenses
    payment_method_labels = dict(Transaction.PAYMENT_METHOD_CHOICES)
    payment_method_rows = (
        user_transactions.filter(transaction_type=Transaction.EXPENSE)
        .order_by()
        .values('payment_method')
        .annotate(total=Sum('amount'), tx_count=Count('id'))
        .order_by('-total')
    )
    payment_methods_breakdown = []
    for row in payment_method_rows:
        method_total = row['total'] or Decimal('0.00')
        pct = round(float((method_total / total_expenses) * 100)) if total_expenses > 0 else 0
        payment_methods_breakdown.append({
            'method_key': row['payment_method'],
            'label': payment_method_labels.get(row['payment_method'], row['payment_method']),
            'count': row['tx_count'],
            'total_display': format_inr_indian(method_total, include_decimals=False),
            'percentage': pct,
            'progress_width': min(pct, 100),
        })

    # Recent income entries (latest 5)
    recent_income_qs = (
        user_transactions.filter(transaction_type=Transaction.INCOME)
        .select_related('category')
        .order_by('-date', '-created_at')[:5]
    )
    recent_income = [
        {
            'title': tx.title,
            'category_name': tx.category.name,
            'date': tx.date,
            'amount_display': f'+{format_inr_indian(tx.amount, include_decimals=True)}',
        }
        for tx in recent_income_qs
    ]

    # Quick transactions table (latest 6 across income and expenses)
    quick_transactions_qs = (
        user_transactions.select_related('category')
        .order_by('-date', '-created_at')[:6]
    )
    quick_transactions = [
        {
            'title': tx.title,
            'category_name': tx.category.name,
            'transaction_type': tx.transaction_type,
            'type_label': tx.get_transaction_type_display(),
            'payment_method_display': tx.get_payment_method_display(),
            'date': tx.date,
            'amount_display': (
                f'+{format_inr_indian(tx.amount, include_decimals=True)}'
                if tx.transaction_type == Transaction.INCOME
                else f'-{format_inr_indian(tx.amount, include_decimals=True)}'
            ),
        }
        for tx in quick_transactions_qs
    ]

    context = {
        'today': today,
        'total_income': total_income,
        'total_expenses': total_expenses,
        'available_balance': available_balance,
        'current_month_expenses': current_month_expenses,
        'total_income_display': format_inr(total_income),
        'total_expenses_display': format_inr(total_expenses),
        'available_balance_display': format_inr(available_balance),
        'current_month_expenses_display': format_inr(current_month_expenses),
        'monthly_budget_overview': monthly_budget_overview,
        'recent_expenses': recent_expenses,
        'recent_income': recent_income,
        'quick_transactions': quick_transactions,
        'payment_methods_breakdown': payment_methods_breakdown,
        'budget_breakdown': budget_breakdown,
        'overview_kpis': overview_kpis,
        'monthly_chart_data': {
            'labels': month_names,
            'income': monthly_income,
            'expense': monthly_expense,
        },
        'spending_activity_data': {
            'labels': month_names,
            'expenses': monthly_expense,
        },
        'has_spending_activity': any(value > 0 for value in monthly_expense),
        'category_chart_data': {
            'labels': category_labels,
            'amounts': category_amounts,
        },
        'has_category_expenses': bool(category_labels),
    }
    return render(request, 'tracker/dashboard.html', context)


@login_required
def transaction_list(request):
    user_transactions = Transaction.objects.filter(user=request.user)
    transactions = (
        user_transactions
        .select_related('category')
        .order_by('-date', '-created_at')
    )

    search_query = request.GET.get('search', '').strip()
    transaction_type = request.GET.get('transaction_type', '').strip()
    payment_method = request.GET.get('payment_method', '').strip()
    category_id = request.GET.get('category', '').strip()
    start_date = request.GET.get('start_date', '').strip()
    end_date = request.GET.get('end_date', '').strip()

    if search_query:
        transactions = transactions.filter(title__icontains=search_query)

    if transaction_type in (Transaction.INCOME, Transaction.EXPENSE):
        transactions = transactions.filter(transaction_type=transaction_type)
    else:
        transaction_type = ''

    valid_payment_methods = {choice[0] for choice in Transaction.PAYMENT_METHOD_CHOICES}
    if payment_method in valid_payment_methods:
        transactions = transactions.filter(payment_method=payment_method)
    else:
        payment_method = ''

    selected_category = ''
    if category_id.isdigit():
        selected_category = category_id
        transactions = transactions.filter(
            category_id=int(category_id),
            category__user=request.user,
        )

    parsed_start = parse_date(start_date) if start_date else None
    if start_date and not parsed_start:
        messages.error(request, 'Invalid start date format.')
        start_date = ''

    parsed_end = parse_date(end_date) if end_date else None
    if end_date and not parsed_end:
        messages.error(request, 'Invalid end date format.')
        end_date = ''

    if parsed_start and parsed_end and parsed_start > parsed_end:
        messages.error(request, 'Start date cannot be later than end date.')
        transactions = transactions.none()
    else:
        if parsed_start:
            transactions = transactions.filter(date__gte=parsed_start)
        if parsed_end:
            transactions = transactions.filter(date__lte=parsed_end)

    filtered_totals = transactions.aggregate(
        total_income=Sum(
            'amount', filter=Q(transaction_type=Transaction.INCOME)
        ),
        total_expenses=Sum(
            'amount', filter=Q(transaction_type=Transaction.EXPENSE)
        ),
    )
    total_income = filtered_totals['total_income'] or Decimal('0.00')
    total_expenses = filtered_totals['total_expenses'] or Decimal('0.00')

    paginator = Paginator(transactions, 10)
    page_number = request.GET.get('page')
    page_obj = paginator.get_page(page_number)
    filtered_transaction_count = paginator.count
    transaction_count = filtered_transaction_count

    today = timezone.localdate()
    current_month_start, next_month_start = _month_date_bounds(today.year, today.month)
    previous_month = current_month_start - timedelta(days=1)
    previous_month_start, _ = _month_date_bounds(previous_month.year, previous_month.month)
    monthly_totals = user_transactions.filter(
        date__gte=previous_month_start,
        date__lt=next_month_start,
    ).aggregate(
        current_income=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.INCOME,
                date__gte=current_month_start,
            ),
        ),
        current_expenses=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__gte=current_month_start,
            ),
        ),
        previous_income=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.INCOME,
                date__lt=current_month_start,
            ),
        ),
        previous_expenses=Sum(
            'amount',
            filter=Q(
                transaction_type=Transaction.EXPENSE,
                date__lt=current_month_start,
            ),
        ),
        current_count=Count('pk', filter=Q(date__gte=current_month_start)),
    )
    month_income = monthly_totals['current_income'] or Decimal('0.00')
    month_expenses = monthly_totals['current_expenses'] or Decimal('0.00')
    previous_month_totals = {
        Transaction.INCOME: monthly_totals['previous_income'] or Decimal('0.00'),
        Transaction.EXPENSE: monthly_totals['previous_expenses'] or Decimal('0.00'),
    }

    def get_month_change(current, previous, higher_is_better):
        if current == previous:
            return {'label': 'No change vs last month', 'tone': 'neutral'}
        if previous == 0:
            favorable = current > 0 if higher_is_better else current == 0
            return {
                'label': 'New this month' if current else 'No change vs last month',
                'tone': 'positive' if favorable else 'negative',
            }
        percentage = round(abs(float((current - previous) / previous * 100)), 1)
        increased = current > previous
        favorable = increased == higher_is_better
        arrow = '↑' if increased else '↓'
        return {
            'label': f'{arrow} {percentage:g}% vs last month',
            'tone': 'positive' if favorable else 'negative',
        }

    month_transaction_count = monthly_totals['current_count']

    query_params = request.GET.copy()
    if 'page' in query_params:
        query_params.pop('page')
    filter_query = query_params.urlencode()

    user_categories = Category.objects.filter(user=request.user).order_by(
        'category_type',
        'name',
    )
    has_filters = any([
        search_query,
        transaction_type,
        payment_method,
        selected_category,
        start_date,
        end_date,
    ])

    context = {
        'page_obj': page_obj,
        'transactions': page_obj,
        'categories': user_categories,
        'total_income': total_income,
        'total_expenses': total_expenses,
        'total_income_display': format_inr(total_income),
        'total_expenses_display': format_inr(total_expenses),
        'transaction_count': transaction_count,
        'filtered_transaction_count': filtered_transaction_count,
        'month_income_display': format_inr(month_income),
        'month_income_parts': split_formatted_inr_display(format_inr(month_income)),
        'month_expenses_display': format_inr(month_expenses),
        'month_expenses_parts': split_formatted_inr_display(format_inr(month_expenses)),
        'month_transaction_count': month_transaction_count,
        'summary_month_label': today.strftime('%b %Y'),
        'income_month_change': get_month_change(
            month_income,
            previous_month_totals.get(Transaction.INCOME, Decimal('0.00')),
            higher_is_better=True,
        ),
        'expense_month_change': get_month_change(
            month_expenses,
            previous_month_totals.get(Transaction.EXPENSE, Decimal('0.00')),
            higher_is_better=False,
        ),
        'search_query': search_query,
        'selected_type': transaction_type,
        'selected_payment_method': payment_method,
        'payment_method_choices': Transaction.PAYMENT_METHOD_CHOICES,
        'selected_category': selected_category,
        'start_date': start_date,
        'end_date': end_date,
        'filter_query': filter_query,
        'has_filters': has_filters,
    }
    return render(request, 'tracker/transaction_list.html', context)


@login_required
def add_transaction(request):
    initial_data = {}
    preset_type = request.GET.get('type')
    if preset_type in (Transaction.INCOME, Transaction.EXPENSE):
        initial_data['transaction_type'] = preset_type

    if request.method == 'POST':
        form = TransactionForm(request.POST, user=request.user)
        if form.is_valid():
            transaction = form.save(commit=False)
            transaction.user = request.user
            transaction.save()
            message = f'Transaction "{transaction.title}" added successfully.'
            if is_ajax_request(request):
                return ajax_success(message, {'id': transaction.pk}, reverse('transactions'))
            messages.success(request, message)
            return redirect('transactions')
        if is_ajax_request(request):
            return ajax_form_errors(form)
        messages.error(request, 'Please correct the errors below.')
    else:
        form = TransactionForm(user=request.user, initial=initial_data)

    category_types = {
        str(category.id): category.category_type
        for category in form.fields['category'].queryset
    }

    context = {
        'form': form,
        'is_edit': False,
        'category_types': category_types,
    }
    return render(request, 'tracker/transaction_form.html', context)


@login_required
def edit_transaction(request, pk):
    transaction = get_object_or_404(Transaction, pk=pk, user=request.user)

    if request.method == 'POST':
        form = TransactionForm(request.POST, instance=transaction, user=request.user)
        if form.is_valid():
            updated_transaction = form.save(commit=False)
            updated_transaction.user = request.user
            updated_transaction.save()
            message = f'Transaction "{updated_transaction.title}" updated successfully.'
            if is_ajax_request(request):
                return ajax_success(message, {'id': updated_transaction.pk}, reverse('transactions'))
            messages.success(
                request,
                message,
            )
            return redirect('transactions')
        if is_ajax_request(request):
            return ajax_form_errors(form)
        messages.error(request, 'Please correct the errors below.')
    else:
        form = TransactionForm(instance=transaction, user=request.user)

    category_types = {
        str(category.id): category.category_type
        for category in form.fields['category'].queryset
    }

    context = {
        'form': form,
        'transaction': transaction,
        'is_edit': True,
        'category_types': category_types,
    }
    return render(request, 'tracker/transaction_form.html', context)


@login_required
def delete_transaction(request, pk):
    transaction = get_object_or_404(Transaction, pk=pk, user=request.user)

    if request.method == 'POST':
        now = timezone.now()
        Transaction.all_objects.filter(
            deleted_at__lte=now - timedelta(seconds=TRANSACTION_UNDO_SECONDS),
        ).delete()
        title = transaction.title
        transaction.deleted_at = now
        transaction.save(update_fields=['deleted_at'])
        if request.headers.get('X-Requested-With') == 'Rupio-Delete-Transaction':
            return JsonResponse({
                'ok': True,
                'title': title,
                'undo_url': reverse('undo_transaction_delete', args=[transaction.pk]),
                'finalize_url': reverse('finalize_transaction_delete', args=[transaction.pk]),
            })
        messages.success(request, f'Transaction "{title}" deleted successfully.')
        return redirect('transactions')

    return redirect('transactions')


@login_required
@require_POST
def undo_transaction_delete(request, pk):
    undo_cutoff = timezone.now() - timedelta(seconds=TRANSACTION_UNDO_SECONDS)
    transaction = get_object_or_404(
        Transaction.all_objects,
        pk=pk,
        user=request.user,
        deleted_at__gte=undo_cutoff,
    )
    transaction.deleted_at = None
    transaction.save(update_fields=['deleted_at'])
    return JsonResponse({'ok': True})


@login_required
@require_POST
def finalize_transaction_delete(request, pk):
    delete_cutoff = timezone.now() - timedelta(seconds=TRANSACTION_UNDO_SECONDS)
    deleted_count, _ = Transaction.all_objects.filter(
        pk=pk,
        user=request.user,
        deleted_at__lte=delete_cutoff,
    ).delete()
    return JsonResponse({'ok': True, 'deleted': bool(deleted_count)})


@login_required
def category_list(request):
    all_categories = Category.objects.filter(user=request.user)
    total_categories = all_categories.count()
    income_count = all_categories.filter(category_type=Category.INCOME).count()
    expense_count = all_categories.filter(category_type=Category.EXPENSE).count()
    icon_classes = category_icon_classes(
        all_categories.values("pk", "name", "category_type")
    )

    filtered_categories = all_categories.annotate(
        transaction_count=Count(
            'transactions',
            filter=Q(transactions__deleted_at__isnull=True),
        )
    ).order_by('name')

    search_query = request.GET.get('search', '').strip()
    category_type = request.GET.get('category_type', '').strip()

    if search_query:
        filtered_categories = filtered_categories.filter(name__icontains=search_query)

    if category_type in (Category.INCOME, Category.EXPENSE):
        filtered_categories = filtered_categories.filter(category_type=category_type)
    else:
        category_type = ''

    income_categories = list(filtered_categories.filter(category_type=Category.INCOME))
    expense_categories = list(filtered_categories.filter(category_type=Category.EXPENSE))
    for category in (*income_categories, *expense_categories):
        category.icon_class = icon_classes.get(category.pk, "bi-tag")

    has_filters = bool(search_query or category_type)

    context = {
        'total_categories': total_categories,
        'income_count': income_count,
        'expense_count': expense_count,
        'income_categories': income_categories,
        'expense_categories': expense_categories,
        'search_query': search_query,
        'selected_type': category_type,
        'has_filters': has_filters,
    }
    return render(request, 'tracker/category_list.html', context)


@login_required
def add_category(request):
    initial_data = {}
    preset_type = request.GET.get('type')
    if preset_type in (Category.INCOME, Category.EXPENSE):
        initial_data['category_type'] = preset_type

    if request.method == 'POST':
        form = CategoryForm(request.POST, user=request.user)
        if form.is_valid():
            category = form.save(commit=False)
            category.user = request.user
            category.save()
            message = f'Category "{category.name}" added successfully.'
            if is_ajax_request(request):
                return ajax_success(message, {'id': category.pk}, reverse('categories'))
            messages.success(request, message)
            return redirect('categories')
        if is_ajax_request(request):
            return ajax_form_errors(form)
        messages.error(request, 'Please correct the errors below.')
    else:
        form = CategoryForm(user=request.user, initial=initial_data)

    context = {
        'form': form,
        'is_edit': False,
        'has_transactions': False,
        'has_budgets': False,
    }
    return render(request, 'tracker/category_form.html', context)


@login_required
def edit_category(request, pk):
    category = get_object_or_404(Category, pk=pk, user=request.user)
    has_transactions = category.transactions.filter(deleted_at__isnull=True).exists()
    has_budgets = category.budgets.exists()

    if request.method == 'POST':
        form = CategoryForm(request.POST, instance=category, user=request.user)
        if form.is_valid():
            updated_category = form.save(commit=False)
            updated_category.user = request.user
            updated_category.save()
            message = f'Category "{updated_category.name}" updated successfully.'
            if is_ajax_request(request):
                return ajax_success(message, {'id': updated_category.pk}, reverse('categories'))
            messages.success(
                request,
                message,
            )
            return redirect('categories')
        if is_ajax_request(request):
            return ajax_form_errors(form)
        messages.error(request, 'Please correct the errors below.')
    else:
        form = CategoryForm(instance=category, user=request.user)

    context = {
        'form': form,
        'category': category,
        'is_edit': True,
        'has_transactions': has_transactions,
        'has_budgets': has_budgets,
    }
    return render(request, 'tracker/category_form.html', context)


@login_required
def delete_category(request, pk):
    category = get_object_or_404(Category, pk=pk, user=request.user)
    linked_transaction_count = category.transactions.filter(deleted_at__isnull=True).count()

    if request.method == 'POST':
        if linked_transaction_count > 0:
            error_message = (
                f'Cannot delete "{category.name}" because it is currently used by '
                f'{linked_transaction_count} transaction(s).'
            )
            if is_ajax_request(request):
                return JsonResponse({'success': False, 'message': error_message, 'errors': {}}, status=409)
            messages.error(
                request,
                error_message,
            )
            return redirect('categories')

        category_name = category.name
        category.delete()
        message = f'Category "{category_name}" deleted successfully.'
        if is_ajax_request(request):
            return ajax_success(message, {'id': pk}, reverse('categories'))
        messages.success(request, message)
        return redirect('categories')

    context = {
        'category': category,
        'linked_transaction_count': linked_transaction_count,
    }
    return render(request, 'tracker/category_delete.html', context)


@login_required
def budget_view(request):
    today = timezone.localdate()
    category_icon_map = category_icon_classes(
        Category.objects.filter(user=request.user).values("pk", "name", "category_type")
    )

    raw_month = request.GET.get('month', '').strip()
    raw_year = request.GET.get('year', '').strip()

    selected_month = today.month
    if raw_month.isdigit() and 1 <= int(raw_month) <= 12:
        selected_month = int(raw_month)

    selected_year = today.year
    if raw_year.isdigit() and 2000 <= int(raw_year) <= 2100:
        selected_year = int(raw_year)

    month_name = dict(MONTH_CHOICES).get(selected_month, '')

    budget_years = set(range(today.year - 2, today.year + 4))
    existing_budget_years = Budget.objects.filter(user=request.user).values_list(
        'year', flat=True
    ).distinct()
    budget_years.update(existing_budget_years)
    budget_years.add(selected_year)
    year_choices = sorted(budget_years)

    month_start, next_month_start = _month_date_bounds(selected_year, selected_month)
    monthly_expense_qs = Transaction.objects.filter(
        user=request.user,
        transaction_type=Transaction.EXPENSE,
        date__gte=month_start,
        date__lt=next_month_start,
    )

    category_spending_rows = list(
        monthly_expense_qs.order_by()
        .values('category_id')
        .annotate(total=Sum('amount'))
    )
    spending_by_category = {
        row['category_id']: row['total'] or Decimal('0.00')
        for row in category_spending_rows
    }
    total_monthly_expenses = sum(
        spending_by_category.values(), Decimal('0.00')
    )

    overall_budget = Budget.objects.filter(
        user=request.user,
        month=selected_month,
        year=selected_year,
        category__isnull=True,
    ).first()

    overall_summary = None
    if overall_budget:
        overall_metrics = calculate_budget_metrics(overall_budget.amount, total_monthly_expenses)
        overall_summary = {
            'budget': overall_budget,
            'budget_amount': overall_budget.amount,
            'budget_display': format_inr(overall_budget.amount),
            'spent_amount': total_monthly_expenses,
            'spent_display': format_inr(total_monthly_expenses),
            'remaining_display': format_inr(overall_metrics['remaining']),
            'exceeded_display': format_inr(overall_metrics['exceeded_amount']),
            **overall_metrics,
        }

    category_budgets = (
        Budget.objects.filter(
            user=request.user,
            month=selected_month,
            year=selected_year,
            category__isnull=False,
        )
        .select_related('category')
        .order_by('category__name')
    )

    category_budget_items = []
    exceeded_categories = []

    for cat_budget in category_budgets:
        spent = spending_by_category.get(cat_budget.category_id, Decimal('0.00'))
        metrics = calculate_budget_metrics(cat_budget.amount, spent)
        if metrics['is_exceeded']:
            exceeded_categories.append(cat_budget.category.name)

        category_budget_items.append({
            'budget': cat_budget,
            'category': cat_budget.category,
            'icon_class': category_icon_map.get(cat_budget.category_id, 'bi-tag'),
            'budget_amount': cat_budget.amount,
            'budget_display': format_inr(cat_budget.amount),
            'budget_compact_display': format_inr_indian(cat_budget.amount, include_decimals=False),
            'spent_amount': spent,
            'spent_display': format_inr(spent),
            'spent_compact_display': format_inr_indian(spent, include_decimals=False),
            'remaining_display': format_inr(metrics['remaining']),
            'remaining_compact_display': format_inr_indian(metrics['remaining'], include_decimals=False),
            'exceeded_display': format_inr(metrics['exceeded_amount']),
            'exceeded_compact_display': format_inr_indian(metrics['exceeded_amount'], include_decimals=False),
            'percentage_display': f"{metrics['percentage']:g}",
            **metrics,
        })

    has_any_budget = bool(overall_summary or category_budget_items)

    context = {
        'selected_month': selected_month,
        'selected_year': selected_year,
        'month_name': month_name,
        'month_choices': MONTH_CHOICES,
        'year_choices': year_choices,
        'total_monthly_expenses': total_monthly_expenses,
        'total_monthly_expenses_display': format_inr(total_monthly_expenses),
        'overall_summary': overall_summary,
        'category_budget_items': category_budget_items,
        'exceeded_categories': exceeded_categories,
        'has_any_budget': has_any_budget,
    }
    return render(request, 'tracker/budget.html', context)


@login_required
def set_budget(request):
    today = timezone.localdate()
    budget_id = request.GET.get('budget') or request.POST.get('budget_id')
    existing_budget = None

    if budget_id and str(budget_id).isdigit():
        existing_budget = get_object_or_404(Budget, pk=int(budget_id), user=request.user)

    if request.method == 'POST':
        target_instance = existing_budget

        if target_instance is None:
            raw_month = request.POST.get('month', '').strip()
            raw_year = request.POST.get('year', '').strip()
            raw_category = request.POST.get('category', '').strip()

            if raw_month.isdigit() and raw_year.isdigit():
                lookup_filters = {
                    'user': request.user,
                    'month': int(raw_month),
                    'year': int(raw_year),
                }
                if raw_category.isdigit():
                    lookup_filters['category_id'] = int(raw_category)
                elif not raw_category:
                    lookup_filters['category__isnull'] = True

                if 'category_id' in lookup_filters or 'category__isnull' in lookup_filters:
                    target_instance = Budget.objects.filter(**lookup_filters).first()

        is_updating = target_instance is not None
        form = BudgetForm(request.POST, instance=target_instance, user=request.user)

        if form.is_valid():
            budget = form.save(commit=False)
            budget.user = request.user
            budget.save()

            label = budget.category.name if budget.category else 'Overall Monthly'
            message = (
                f'{label} budget updated to {budget.formatted_amount()}.'
                if is_updating
                else f'{label} budget set to {budget.formatted_amount()}.'
            )
            budget_url = f"{reverse('budget')}?month={budget.month}&year={budget.year}"
            if is_ajax_request(request):
                return ajax_success(message, {'id': budget.pk}, budget_url)
            if is_updating:
                messages.success(request, message)
            else:
                messages.success(request, message)
            return redirect(budget_url)

        if is_ajax_request(request):
            return ajax_form_errors(form)
        messages.error(request, 'Please correct the errors below.')
    else:
        initial_data = {
            'month': today.month,
            'year': today.year,
        }
        raw_month = request.GET.get('month', '').strip()
        raw_year = request.GET.get('year', '').strip()
        raw_category = request.GET.get('category', '').strip()

        if raw_month.isdigit() and 1 <= int(raw_month) <= 12:
            initial_data['month'] = int(raw_month)
        if raw_year.isdigit() and 2000 <= int(raw_year) <= 2100:
            initial_data['year'] = int(raw_year)
        if raw_category.isdigit():
            initial_data['category'] = int(raw_category)

        form = BudgetForm(
            instance=existing_budget,
            user=request.user,
            initial=None if existing_budget else initial_data,
        )

    context = {
        'form': form,
        'existing_budget': existing_budget,
        'is_edit': existing_budget is not None,
    }
    return render(request, 'tracker/budget_form.html', context)


@login_required
def delete_budget(request, pk):
    budget = get_object_or_404(Budget, pk=pk, user=request.user)
    month = budget.month
    year = budget.year
    label = budget.category.name if budget.category else 'Overall Monthly'

    if request.method == 'POST':
        budget.delete()
        message = f'{label} budget deleted successfully.'
        budget_url = f"{reverse('budget')}?month={month}&year={year}"
        if is_ajax_request(request):
            return ajax_success(message, {'id': pk}, budget_url)
        messages.success(request, message)
        return redirect(budget_url)

    return render(
        request,
        'tracker/budget_delete.html',
        {
            'budget': budget,
            'budget_label': label,
            'month_name': dict(MONTH_CHOICES).get(month, ''),
        },
    )


@login_required
def reports_view(request):
    today = timezone.localdate()
    filtered_transactions, filter_data = get_filtered_report_transactions(
        request,
        validate_range=True,
    )

    filtered_summary = filtered_transactions.aggregate(
        total_income=Sum(
            'amount', filter=Q(transaction_type=Transaction.INCOME)
        ),
        total_expenses=Sum(
            'amount', filter=Q(transaction_type=Transaction.EXPENSE)
        ),
        transaction_count=Count('pk'),
    )
    total_income = filtered_summary['total_income'] or Decimal('0.00')
    total_expenses = filtered_summary['total_expenses'] or Decimal('0.00')
    available_balance = total_income - total_expenses
    transaction_count = filtered_summary['transaction_count']

    # Daily Expense Summary
    daily_rows = (
        filtered_transactions.filter(transaction_type=Transaction.EXPENSE)
        .order_by()
        .values('date')
        .annotate(
            total_expense=Sum('amount'),
            tx_count=Count('id'),
        )
        .order_by('-date')
    )
    daily_summary = [
        {
            'date': row['date'],
            'total_expense': row['total_expense'] or Decimal('0.00'),
            'total_expense_display': format_inr(row['total_expense'] or Decimal('0.00')),
            'tx_count': row['tx_count'],
        }
        for row in daily_rows
    ]

    # Monthly Summary & Chart Data for Selected Year (defaults to date-range year or current year)
    parsed_start = parse_date(filter_data['start_date']) if filter_data['start_date'] else None
    parsed_end = parse_date(filter_data['end_date']) if filter_data['end_date'] else None
    chart_year = (
        filter_data['selected_year']
        or (parsed_start.year if parsed_start else None)
        or (parsed_end.year if parsed_end else None)
        or today.year
    )
    month_names_short = [
        'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ]
    month_name_map = dict(MONTH_CHOICES)
    monthly_income_totals = [Decimal('0.00')] * 12
    monthly_expense_totals = [Decimal('0.00')] * 12

    monthly_rows = (
        filtered_transactions.filter(
            date__gte=date(chart_year, 1, 1),
            date__lt=date(chart_year + 1, 1, 1),
        )
        .order_by()
        .annotate(month=ExtractMonth('date'))
        .values('month', 'transaction_type')
        .annotate(total=Sum('amount'))
    )

    for row in monthly_rows:
        idx = row['month'] - 1
        amount = row['total'] or Decimal('0.00')
        if row['transaction_type'] == Transaction.INCOME:
            monthly_income_totals[idx] += amount
        elif row['transaction_type'] == Transaction.EXPENSE:
            monthly_expense_totals[idx] += amount

    monthly_summary = []
    for i in range(12):
        inc = monthly_income_totals[i]
        exp = monthly_expense_totals[i]
        if inc > 0 or exp > 0:
            bal = inc - exp
            monthly_summary.append({
                'month_num': i + 1,
                'month_name': month_name_map[i + 1],
                'income': inc,
                'expense': exp,
                'balance': bal,
                'income_display': format_inr(inc),
                'expense_display': format_inr(exp),
                'balance_display': format_inr(bal),
            })

    # Yearly Summary
    yearly_rows = (
        filtered_transactions.order_by()
        .annotate(year=ExtractYear('date'))
        .values('year', 'transaction_type')
        .annotate(total=Sum('amount'))
        .order_by('-year')
    )
    yearly_map = {}
    for row in yearly_rows:
        yr = row['year']
        if yr not in yearly_map:
            yearly_map[yr] = {
                'year': yr,
                'income': Decimal('0.00'),
                'expense': Decimal('0.00'),
            }
        amount = row['total'] or Decimal('0.00')
        if row['transaction_type'] == Transaction.INCOME:
            yearly_map[yr]['income'] += amount
        elif row['transaction_type'] == Transaction.EXPENSE:
            yearly_map[yr]['expense'] += amount

    yearly_summary = []
    for yr in sorted(yearly_map.keys(), reverse=True):
        inc = yearly_map[yr]['income']
        exp = yearly_map[yr]['expense']
        bal = inc - exp
        yearly_summary.append({
            'year': yr,
            'income': inc,
            'expense': exp,
            'balance': bal,
            'income_display': format_inr(inc),
            'expense_display': format_inr(exp),
            'balance_display': format_inr(bal),
        })

    # Category-wise Expense Analysis
    category_rows = (
        filtered_transactions.filter(transaction_type=Transaction.EXPENSE)
        .order_by()
        .values('category__name')
        .annotate(total=Sum('amount'))
        .order_by('-total')
    )

    category_summary = []
    category_labels = []
    category_amounts = []

    for row in category_rows:
        cat_name = row['category__name']
        cat_total = row['total'] or Decimal('0.00')
        percentage = round(float((cat_total / total_expenses) * 100), 1) if total_expenses > 0 else 0.0
        category_summary.append({
            'name': cat_name,
            'total': cat_total,
            'total_display': format_inr(cat_total),
            'percentage': percentage,
        })
        category_labels.append(cat_name)
        category_amounts.append(float(cat_total))

    user_categories = Category.objects.filter(user=request.user).order_by(
        'category_type',
        'name',
    )

    available_years = set(range(today.year - 2, today.year + 2))
    tx_years = (
        Transaction.objects.filter(user=request.user)
        .annotate(year=ExtractYear('date'))
        .values_list('year', flat=True)
        .distinct()
    )
    available_years.update(tx_years)
    if filter_data['selected_year']:
        available_years.add(filter_data['selected_year'])
    year_choices = sorted(available_years, reverse=True)

    has_filters = any([
        filter_data['start_date'],
        filter_data['end_date'],
        filter_data['selected_type'],
        filter_data['selected_category'],
        filter_data['selected_month'],
        filter_data['selected_year'],
    ])

    filter_query = request.GET.urlencode()

    context = {
        'total_income': total_income,
        'total_expenses': total_expenses,
        'available_balance': available_balance,
        'transaction_count': transaction_count,
        'total_income_display': format_inr(total_income),
        'total_expenses_display': format_inr(total_expenses),
        'available_balance_display': format_inr(available_balance),
        'total_income_parts': split_formatted_inr_display(format_inr(total_income)),
        'total_expenses_parts': split_formatted_inr_display(format_inr(total_expenses)),
        'available_balance_parts': split_formatted_inr_display(format_inr(available_balance)),
        'daily_summary': daily_summary,
        'monthly_summary': monthly_summary,
        'yearly_summary': yearly_summary,
        'category_summary': category_summary,
        'chart_year': chart_year,
        'monthly_chart_data': {
            'labels': month_names_short,
            'income': [float(v) for v in monthly_income_totals],
            'expense': [float(v) for v in monthly_expense_totals],
        },
        'category_chart_data': {
            'labels': category_labels,
            'amounts': category_amounts,
        },
        'trend_chart_data': {
            'labels': month_names_short,
            'expense': [float(v) for v in monthly_expense_totals],
        },
        'has_monthly_chart_data': any(v > 0 for v in monthly_income_totals) or any(v > 0 for v in monthly_expense_totals),
        'has_expense_trend_data': any(v > 0 for v in monthly_expense_totals),
        'has_category_expenses': bool(category_labels),
        'categories': user_categories,
        'month_choices': MONTH_CHOICES,
        'year_choices': year_choices,
        'has_filters': has_filters,
        'filter_query': filter_query,
        **filter_data,
    }
    return render(request, 'tracker/reports.html', context)


@login_required
def export_transactions_csv(request):
    filtered_transactions, _ = get_filtered_report_transactions(
        request,
        validate_range=False,
    )

    response = HttpResponse(content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = 'attachment; filename="rupio_transactions.csv"'
    response.write('\ufeff')

    writer = csv.writer(response)
    writer.writerow([
        'Transaction ID',
        'Transaction Title',
        'Category',
        'Transaction Type',
        'Amount',
        'Payment Method',
        'Transaction Date',
        'Description',
    ])

    for tx in filtered_transactions:
        writer.writerow([
            tx.id,
            tx.title,
            tx.category.name,
            tx.get_transaction_type_display(),
            f'{tx.amount:.2f}',
            tx.get_payment_method_display(),
            tx.date.strftime('%Y-%m-%d'),
            tx.description,
        ])

    return response


def register_view(request):
    from adminpanel.models import PlatformSettings

    if request.user.is_authenticated:
        return redirect('dashboard')

    platform_settings = PlatformSettings.current()
    if not platform_settings.allow_registrations:
        return render(request, 'registration/register.html', {'registration_closed': True, 'form': RegisterForm()})

    if request.method == 'POST':
        form = RegisterForm(request.POST)
        if form.is_valid():
            user = form.save()
            create_default_categories(user)
            preferences = user.account_preferences
            preferences.preferred_currency = platform_settings.default_currency
            preferences.save(update_fields=['preferred_currency'])
            login(request, user)
            _set_login_session_expiry(request, user)
            messages.success(
                request,
                f'Your account has been created successfully. Welcome to RUPIO, {user.username}!',
            )
            return redirect('dashboard')
        messages.error(request, 'Please correct the errors below.')
    else:
        form = RegisterForm()

    return render(request, 'registration/register.html', {'form': form})


def login_view(request):
    from adminpanel.models import AuditLog

    if request.user.is_authenticated:
        return redirect('dashboard')

    if request.method == 'GET' and request.GET.get('password-reset') == 'success':
        messages.success(request, 'Password reset successfully. You can now sign in with your new password.')

    if request.method == 'POST':
        form = EmailAuthenticationForm(request, data=request.POST)
        apply_bootstrap_classes(form)
        if form.is_valid():
            user = form.get_user()
            if user is not None:
                login(request, user)
                _set_login_session_expiry(request, user)
                AuditLog.objects.create(actor=user, category='authentication', action='user_login', description='User signed in to RUPIO.', ip_address=request.META.get('REMOTE_ADDR'))
                messages.success(request, f'Welcome back, {user.username}!')
                return redirect('dashboard')
        messages.error(request, 'Invalid email address or password. Please try again.')
        AuditLog.objects.create(actor=None, category='authentication', severity=AuditLog.WARNING,
                                action='user_login_failed', description='Failed user sign-in attempt.',
                                ip_address=request.META.get('REMOTE_ADDR'))
    else:
        form = EmailAuthenticationForm(request)
        apply_bootstrap_classes(form)

    return render(request, 'registration/login.html', {'form': form})


@login_required
@require_POST
def logout_view(request):
    logout(request)
    if is_ajax_request(request):
        return ajax_success('You have been logged out successfully.', redirect_url=reverse('login'))
    return redirect('login')


@login_required
@require_POST
def logout_all_sessions_view(request):
    user_id = str(request.user.pk)
    session_keys = []
    active_sessions = Session.objects.filter(expire_date__gt=timezone.now()).only('session_key', 'session_data')
    for stored_session in active_sessions.iterator(chunk_size=200):
        decoded = stored_session.get_decoded()
        if decoded.get(SESSION_KEY) == user_id:
            session_keys.append(stored_session.session_key)

    if session_keys:
        Session.objects.filter(session_key__in=session_keys).delete()

    logout(request)
    if is_ajax_request(request):
        return ajax_success('You have been signed out on all devices.', redirect_url=reverse('login'))
    return redirect('login')


@login_required
def profile_view(request):
    preferences, preferences_created = AccountPreferences.objects.get_or_create(user=request.user)
    if request.method == 'POST':
        if request.POST.get('form_action') == 'preferences':
            currency = request.POST.get('preferred_currency', 'INR')
            valid_currencies = {choice[0] for choice in AccountPreferences.CURRENCY_CHOICES}
            if currency not in valid_currencies:
                if is_ajax_request(request):
                    return JsonResponse({
                        'success': False,
                        'message': 'Choose a supported currency.',
                        'errors': {'preferred_currency': ['Choose a supported currency.']},
                    }, status=400)
                messages.error(request, 'Choose a supported currency.')
            else:
                preferences.preferred_currency = currency
                preferences.budget_alerts = request.POST.get('budget_alerts') == 'on'
                preferences.weekly_digest = request.POST.get('weekly_digest') == 'on'
                preferences.save()
                message = 'Your preferences have been updated.'
                if is_ajax_request(request):
                    return ajax_success(message, redirect_url=reverse('profile'))
                messages.success(request, message)
                return redirect('profile')
            form = ProfileForm(instance=request.user)
        else:
            form = ProfileForm(request.POST, request.FILES, instance=request.user)
            phone = request.POST.get('phone', '').strip()
            storage_failure_handled = False
            if len(phone) > 30:
                form.add_error(None, 'Phone number must be 30 characters or fewer.')
            if form.is_valid():
                old_photo = preferences.profile_photo
                photo = form.cleaned_data.get('profile_photo')
                photo_storage_error = None
                if photo:
                    try:
                        preferences.profile_photo.save(photo.name, photo, save=False)
                    except MEDIA_STORAGE_ERRORS as exc:
                        photo_storage_error = exc

                if photo_storage_error:
                    storage_failure_handled = True
                    logger.warning(
                        'Profile update stopped because profile image storage failed (%s).',
                        type(photo_storage_error).__name__,
                    )
                    message = (
                        'Profile photo storage is temporarily unavailable. '
                        'Your profile was not changed; please try again later.'
                    )
                    form.add_error('profile_photo', message)
                    if is_ajax_request(request):
                        return ajax_form_errors(form, message)
                    messages.error(request, message)
                else:
                    form.save()
                    if not photo and form.cleaned_data.get('remove_profile_photo'):
                        preferences.profile_photo = ''
                    preferences.phone = phone
                    preferences.save()
                    cleanup_failed = False
                    if old_photo and old_photo.name != preferences.profile_photo.name:
                        try:
                            old_photo.delete(save=False)
                        except MEDIA_STORAGE_ERRORS as exc:
                            logger.warning(
                                'Previous profile image cleanup failed (%s).',
                                type(exc).__name__,
                            )
                            cleanup_failed = True
                    message = 'Your profile has been updated successfully.'
                    if cleanup_failed:
                        message += ' The previous image could not be removed from storage.'
                    if is_ajax_request(request):
                        return ajax_success(message, redirect_url=reverse('profile'))
                    messages.success(request, message)
                    return redirect('profile')
            if is_ajax_request(request):
                return ajax_form_errors(form)
            if not storage_failure_handled:
                messages.error(request, 'Please correct the errors below.')
    else:
            form = ProfileForm(instance=request.user)

    user_agent = request.META.get('HTTP_USER_AGENT', '')
    browser = 'Browser'
    for marker, label in [('Edg/', 'Edge'), ('Firefox/', 'Firefox'), ('Chrome/', 'Chrome'), ('Safari/', 'Safari')]:
        if marker in user_agent:
            browser = label
            break
    platform = next((name for marker, name in [
        ('Windows', 'Windows'), ('Macintosh', 'macOS'), ('Mac OS', 'macOS'),
        ('Android', 'Android'), ('iPhone', 'iOS'), ('iPad', 'iOS'), ('Linux', 'Linux'),
    ] if marker in user_agent), 'Device')
    full_name = request.user.get_full_name().strip() or request.user.username
    initials = ''.join(part[0] for part in full_name.split()[:2]).upper() or request.user.username[:1].upper()
    return render(request, 'tracker/profile.html', {
        'form': form,
        'profile_preferences': preferences,
        'profile_preferences_created': preferences_created,
        'profile_initials': initials,
        'profile_photo': preferences.profile_photo,
        'profile_full_name': full_name,
        'profile_member_since': request.user.date_joined,
        'profile_session_device': f'{browser} on {platform}',
        'currency_choices': AccountPreferences.CURRENCY_CHOICES,
        'phone_value': request.POST.get('phone', preferences.phone) if request.method == 'POST' else preferences.phone,
    })


@login_required
def export_account_data(request):
    preferences, _ = AccountPreferences.objects.get_or_create(user=request.user)
    data = {
        'account': {
            'username': request.user.username,
            'first_name': request.user.first_name,
            'last_name': request.user.last_name,
            'email': request.user.email,
            'phone': preferences.phone,
            'joined': request.user.date_joined.isoformat(),
        },
        'preferences': {
            'currency': preferences.preferred_currency,
            'budget_alerts': preferences.budget_alerts,
            'weekly_digest': preferences.weekly_digest,
        },
        'categories': list(request.user.categories.order_by('name').values('name', 'category_type', 'created_at')),
        'transactions': list(request.user.transactions.filter(deleted_at__isnull=True).select_related('category').order_by('date', 'pk').values(
            'title', 'amount', 'transaction_type', 'date', 'payment_method', 'description', 'category__name', 'created_at',
        )),
        'budgets': list(request.user.budgets.select_related('category').order_by('-year', '-month').values(
            'amount', 'month', 'year', 'category__name', 'created_at',
        )),
    }
    response = JsonResponse(data, json_dumps_params={'indent': 2})
    response['Content-Disposition'] = 'attachment; filename="rupio-account-data.json"'
    return response


@login_required
@require_POST
def delete_account_view(request):
    if request.POST.get('confirm_delete') != 'yes':
        if is_ajax_request(request):
            return JsonResponse({
                'success': False,
                'message': 'Confirm account deletion to continue.',
                'errors': {'confirm_delete': ['Confirm account deletion to continue.']},
            }, status=400)
        messages.error(request, 'Confirm account deletion to continue.')
        return redirect('profile')
    user = request.user
    logout(request)
    user.delete()
    message = 'Your account and associated data have been deleted.'
    if is_ajax_request(request):
        return ajax_success(message, redirect_url=reverse('login'))
    messages.success(request, message)
    return redirect('login')


@login_required
def change_password_view(request):
    if request.method == 'POST':
        form = PasswordChangeForm(request.user, request.POST)
        apply_bootstrap_classes(form)
        if form.is_valid():
            user = form.save()
            update_session_auth_hash(request, user)
            message = 'Your password has been changed successfully.'
            if is_ajax_request(request):
                return ajax_success(message, redirect_url=reverse('profile'))
            messages.success(request, message)
            return redirect('profile')
        if is_ajax_request(request):
            return ajax_form_errors(form)
        messages.error(request, 'Please correct the errors below.')
    else:
        form = PasswordChangeForm(request.user)
        apply_bootstrap_classes(form)

    return render(request, 'tracker/change_password.html', {'form': form})
