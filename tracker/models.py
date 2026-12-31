from decimal import Decimal

from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


class Category(models.Model):
    INCOME = 'income'
    EXPENSE = 'expense'
    CATEGORY_TYPE_CHOICES = [
        (INCOME, 'Income'),
        (EXPENSE, 'Expense'),
    ]

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='categories',
    )
    name = models.CharField(max_length=100)
    category_type = models.CharField(
        max_length=10,
        choices=CATEGORY_TYPE_CHOICES,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = 'Categories'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'name', 'category_type'],
                name='unique_category_per_user_and_type',
            ),
        ]

    def clean(self):
        if self.name:
            self.name = self.name.strip()

        if not self.name:
            raise ValidationError({'name': 'Category name cannot be empty.'})

        if self.user_id and self.category_type:
            duplicate_exists = (
                Category.objects.filter(
                    user=self.user,
                    name__iexact=self.name,
                    category_type=self.category_type,
                )
                .exclude(pk=self.pk)
                .exists()
            )
            if duplicate_exists:
                raise ValidationError(
                    {
                        'name': (
                            f'You already have a {self.get_category_type_display().lower()} '
                            f'category named "{self.name}".'
                        )
                    }
                )

    def __str__(self):
        return f'{self.name} ({self.get_category_type_display()})'


class ActiveTransactionManager(models.Manager):
    def get_queryset(self):
        return super().get_queryset().filter(deleted_at__isnull=True)


class PasswordResetRequest(models.Model):
    """Short lived, session-bound state for the email OTP password reset flow."""

    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.CASCADE, related_name='password_reset_requests')
    email = models.EmailField(db_index=True)
    otp_hash = models.CharField(max_length=128, blank=True)
    expires_at = models.DateTimeField()
    is_verified = models.BooleanField(default=False)
    reset_token_hash = models.CharField(max_length=128, blank=True)
    token_expires_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    resend_count = models.PositiveSmallIntegerField(default=0)
    session_key_hash = models.CharField(max_length=128, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=['email', 'created_at'])]

    def __str__(self):
        return f'Password reset request for {self.email}'


class Transaction(models.Model):
    INCOME = 'income'
    EXPENSE = 'expense'
    TRANSACTION_TYPE_CHOICES = [
        (INCOME, 'Income'),
        (EXPENSE, 'Expense'),
    ]

    CASH = 'cash'
    UPI = 'upi'
    DEBIT_CARD = 'debit_card'
    CREDIT_CARD = 'credit_card'
    BANK_TRANSFER = 'bank_transfer'
    PAYMENT_METHOD_CHOICES = [
        (CASH, 'Cash'),
        (UPI, 'UPI'),
        (DEBIT_CARD, 'Debit Card'),
        (CREDIT_CARD, 'Credit Card'),
        (BANK_TRANSFER, 'Bank Transfer'),
    ]

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='transactions',
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.CASCADE,
        related_name='transactions',
    )
    title = models.CharField(max_length=200)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    transaction_type = models.CharField(
        max_length=10,
        choices=TRANSACTION_TYPE_CHOICES,
    )
    date = models.DateField(default=timezone.localdate)
    payment_method = models.CharField(
        max_length=20,
        choices=PAYMENT_METHOD_CHOICES,
    )
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    objects = ActiveTransactionManager()
    all_objects = models.Manager()

    class Meta:
        ordering = ['-date', '-created_at']
        indexes = [
            models.Index(
                fields=['user', '-date', '-created_at'],
                condition=models.Q(deleted_at__isnull=True),
                name='txn_user_recent_idx',
            ),
            models.Index(
                fields=['user', 'transaction_type', 'date'],
                condition=models.Q(deleted_at__isnull=True),
                name='txn_user_type_date_idx',
            ),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gt=0),
                name='transaction_amount_gt_zero',
            ),
        ]

    def clean(self):
        errors = {}

        if self.amount is not None and self.amount <= 0:
            errors['amount'] = 'Transaction amount must be greater than zero.'

        if self.category_id:
            category_errors = []
            if self.user_id and self.category.user_id != self.user_id:
                category_errors.append('Selected category does not belong to this user.')
            if self.transaction_type and self.category.category_type != self.transaction_type:
                category_errors.append(
                    f'Category type ({self.category.get_category_type_display()}) must match '
                    f'transaction type ({self.get_transaction_type_display()}).'
                )
            if category_errors:
                errors['category'] = category_errors

        if errors:
            raise ValidationError(errors)

    def formatted_amount(self):
        if self.amount is None:
            return ''
        return f'₹{self.amount:,.2f}'

    def __str__(self):
        return f'{self.title} - {self.formatted_amount()}'


class Budget(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='budgets',
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='budgets',
    )
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    month = models.IntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(12)],
    )
    year = models.IntegerField(
        validators=[MinValueValidator(2000), MaxValueValidator(2100)],
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-year', '-month', 'category']
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gt=0),
                name='budget_amount_gt_zero',
            ),
            models.CheckConstraint(
                condition=models.Q(month__gte=1, month__lte=12),
                name='budget_month_between_1_and_12',
            ),
            # Separate partial unique constraints ensure SQLite also prevents
            # duplicate overall monthly budgets where category is NULL.
            models.UniqueConstraint(
                fields=['user', 'month', 'year', 'category'],
                condition=models.Q(category__isnull=False),
                name='unique_category_budget_per_user_month_year',
            ),
            models.UniqueConstraint(
                fields=['user', 'month', 'year'],
                condition=models.Q(category__isnull=True),
                name='unique_overall_budget_per_user_month_year',
            ),
        ]

    def clean(self):
        errors = {}

        if self.amount is not None and self.amount <= 0:
            errors['amount'] = 'Budget amount must be greater than zero.'

        if self.month is not None and not (1 <= self.month <= 12):
            errors['month'] = 'Month must be between 1 and 12.'

        if self.category_id:
            category_errors = []
            if self.user_id and self.category.user_id != self.user_id:
                category_errors.append('Selected category does not belong to this user.')
            if self.category.category_type != Category.EXPENSE:
                category_errors.append(
                    'Category-wise budgets can only be set for expense categories.'
                )
            if category_errors:
                errors['category'] = category_errors

        if errors:
            raise ValidationError(errors)

        if self.user_id and self.month and self.year:
            duplicate_query = Budget.objects.filter(
                user=self.user,
                month=self.month,
                year=self.year,
            ).exclude(pk=self.pk)

            if self.category_id is None:
                if duplicate_query.filter(category__isnull=True).exists():
                    raise ValidationError(
                        'An overall monthly budget already exists for this month and year.'
                    )
            else:
                if duplicate_query.filter(category=self.category).exists():
                    raise ValidationError(
                        'A budget for this category already exists for the selected month and year.'
                    )

    def formatted_amount(self):
        if self.amount is None:
            return ''
        return f'₹{self.amount:,.2f}'

    def __str__(self):
        scope = self.category.name if self.category_id else 'Overall'
        period = f'{self.month:02d}/{self.year}' if self.month and self.year else '--/----'
        return f'{self.user.username} - {scope} ({period}) - {self.formatted_amount()}'


class AccountPreferences(models.Model):
    CURRENCY_CHOICES = [
        ('INR', 'Indian Rupee'),
        ('USD', 'US Dollar'),
        ('EUR', 'Euro'),
        ('GBP', 'British Pound'),
        ('JPY', 'Japanese Yen'),
        ('AUD', 'Australian Dollar'),
    ]

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name='account_preferences',
    )
    phone = models.CharField(max_length=30, blank=True)
    profile_photo = models.FileField(upload_to='profile_photos/%Y/%m/', blank=True)
    preferred_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default='INR')
    budget_alerts = models.BooleanField(default=True)
    weekly_digest = models.BooleanField(default=True)

    def __str__(self):
        return f'{self.user.username} preferences'
