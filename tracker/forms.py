from django import forms
from django.contrib.auth import authenticate
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User
from django.utils import timezone

from .models import AccountPreferences, Budget, Category, Transaction

MONTH_CHOICES = [
    (1, 'January'),
    (2, 'February'),
    (3, 'March'),
    (4, 'April'),
    (5, 'May'),
    (6, 'June'),
    (7, 'July'),
    (8, 'August'),
    (9, 'September'),
    (10, 'October'),
    (11, 'November'),
    (12, 'December'),
]


class EmailAuthenticationForm(AuthenticationForm):
    username = forms.EmailField(
        label='Email Address',
        widget=forms.EmailInput(attrs={
            'class': 'form-control',
            'placeholder': 'Email Address',
            'autocomplete': 'email',
        }),
    )
    password = forms.CharField(
        label='Password',
        strip=False,
        widget=forms.PasswordInput(attrs={
            'placeholder': 'Password',
            'autocomplete': 'current-password',
        }),
    )

    def clean(self):
        email = self.cleaned_data.get('username', '').strip()
        password = self.cleaned_data.get('password')
        if email and password:
            matching_users = list(User.objects.filter(email__iexact=email).order_by('pk')[:2])
            self.user_cache = None
            if len(matching_users) == 1:
                self.user_cache = authenticate(
                    self.request,
                    username=matching_users[0].get_username(),
                    password=password,
                )
            if self.user_cache is None:
                raise self.get_invalid_login_error()
            self.confirm_login_allowed(self.user_cache)
        return self.cleaned_data


class RegisterForm(UserCreationForm):
    full_name = forms.CharField(max_length=300, required=False)
    email = forms.EmailField(required=True)
    phone = forms.CharField(max_length=30, required=False)

    class Meta:
        model = User
        fields = ('username', 'full_name', 'email', 'phone', 'password1', 'password2')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        placeholders = {
            'username': 'Username',
            'full_name': 'Full Name',
            'email': 'Email Address',
            'phone': 'Mobile Number',
            'password1': 'Password',
        }
        for field_name, field in self.fields.items():
            field.widget.attrs.update({
                'class': 'form-control',
                'placeholder': placeholders.get(field_name, ''),
            })
        # A single password entry is shown in the UI. Keep Django's existing
        # UserCreationForm validation by treating it as the confirmation value.
        self.fields['password2'].required = False
        self.fields['password2'].widget = forms.HiddenInput()

    def clean_full_name(self):
        full_name = self.cleaned_data.get('full_name', '').strip()
        if not full_name:
            # Accept older clients posting separate name fields during rollout.
            full_name = ' '.join(filter(None, (
                self.data.get(self.add_prefix('first_name'), '').strip(),
                self.data.get(self.add_prefix('last_name'), '').strip(),
            )))
        if not full_name:
            raise forms.ValidationError('Full name is required.')
        return full_name

    def clean_email(self):
        email = self.cleaned_data.get('email', '').strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise forms.ValidationError('An account with this email address already exists.')
        return email

    def clean(self):
        if self.cleaned_data.get('password1') and not self.cleaned_data.get('password2'):
            self.cleaned_data['password2'] = self.cleaned_data['password1']
        return super().clean()

    def save(self, commit=True):
        user = super().save(commit=False)
        name_parts = self.cleaned_data['full_name'].split(maxsplit=1)
        user.first_name = name_parts[0]
        user.last_name = name_parts[1] if len(name_parts) > 1 else ''
        if commit:
            user.save()
            self.save_m2m()
            preferences, _ = AccountPreferences.objects.get_or_create(user=user)
            preferences.phone = self.cleaned_data.get('phone', '').strip()
            preferences.save(update_fields=['phone'])
        return user


class ProfileForm(forms.ModelForm):
    first_name = forms.CharField(max_length=150, required=True)
    last_name = forms.CharField(max_length=150, required=True)
    email = forms.EmailField(required=True)
    profile_photo = forms.FileField(required=False, label='Profile photo')
    remove_profile_photo = forms.BooleanField(required=False)

    class Meta:
        model = User
        fields = ('first_name', 'last_name', 'email')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        placeholders = {
            'first_name': 'Enter your first name',
            'last_name': 'Enter your last name',
            'email': 'Enter your email address',
        }
        for field_name, field in self.fields.items():
            field.widget.attrs.update({
                'class': 'form-control',
                'placeholder': placeholders.get(field_name, ''),
            })

    def clean_profile_photo(self):
        photo = self.cleaned_data.get('profile_photo')
        if not photo:
            return photo
        if photo.size > 5 * 1024 * 1024:
            raise forms.ValidationError('Choose an image smaller than 5 MB.')
        header = photo.read(12)
        photo.seek(0)
        is_image = (
            header.startswith(b'\xff\xd8\xff')
            or header.startswith(b'\x89PNG\r\n\x1a\n')
            or header.startswith((b'GIF87a', b'GIF89a'))
            or (header[:4] == b'RIFF' and header[8:12] == b'WEBP')
        )
        if not is_image:
            raise forms.ValidationError('Choose a PNG, JPG, GIF, or WebP image.')
        return photo

    def clean_first_name(self):
        first_name = self.cleaned_data.get('first_name', '').strip()
        if not first_name:
            raise forms.ValidationError('First name is required.')
        return first_name

    def clean_last_name(self):
        last_name = self.cleaned_data.get('last_name', '').strip()
        if not last_name:
            raise forms.ValidationError('Last name is required.')
        return last_name

    def clean_email(self):
        email = self.cleaned_data.get('email', '').strip().lower()
        if User.objects.filter(email__iexact=email).exclude(pk=self.instance.pk).exists():
            raise forms.ValidationError('Another account is already using this email address.')
        return email


class CategoryForm(forms.ModelForm):
    class Meta:
        model = Category
        fields = ('name', 'category_type')
        widgets = {
            'name': forms.TextInput(attrs={
                'class': 'form-control',
                'placeholder': 'e.g., Groceries, Bonus, Rent',
            }),
            'category_type': forms.Select(attrs={
                'class': 'form-select',
            }),
        }

    def __init__(self, *args, user=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.user = user
        self.original_category_type = self.instance.category_type if self.instance.pk else None
        self.fields['category_type'].choices = [
            ('', 'Select category type'),
            *Category.CATEGORY_TYPE_CHOICES,
        ]

        if user is not None and not self.instance.pk:
            self.instance.user = user

    def clean_name(self):
        name = self.cleaned_data.get('name', '').strip()
        if not name:
            raise forms.ValidationError('Category name is required.')
        return name

    def clean(self):
        cleaned_data = super().clean()
        name = cleaned_data.get('name')
        category_type = cleaned_data.get('category_type')

        if self.user and name and category_type:
            duplicate_exists = (
                Category.objects.filter(
                    user=self.user,
                    name__iexact=name,
                    category_type=category_type,
                )
                .exclude(pk=self.instance.pk)
                .exists()
            )
            if duplicate_exists:
                self.add_error(
                    'name',
                    f'You already have an {category_type} category named "{name}".',
                )

        if self.instance.pk and self.original_category_type and category_type:
            if category_type != self.original_category_type:
                if self.instance.transactions.filter(deleted_at__isnull=True).exists():
                    self.add_error(
                        'category_type',
                        'Cannot change category type because existing transactions use this category.',
                    )
                if category_type != Category.EXPENSE and self.instance.budgets.exists():
                    self.add_error(
                        'category_type',
                        'Cannot change to Income because existing budgets use this category.',
                    )

        return cleaned_data


class TransactionForm(forms.ModelForm):
    class Meta:
        model = Transaction
        fields = (
            'title',
            'category',
            'amount',
            'transaction_type',
            'date',
            'payment_method',
            'description',
        )
        widgets = {
            'title': forms.TextInput(attrs={
                'class': 'form-control',
                'placeholder': 'e.g., Grocery Shopping, Monthly Salary',
            }),
            'category': forms.Select(attrs={
                'class': 'form-select',
            }),
            'amount': forms.NumberInput(attrs={
                'class': 'form-control',
                'step': '0.01',
                'min': '0.01',
                'placeholder': '0.00',
            }),
            'transaction_type': forms.Select(attrs={
                'class': 'form-select',
            }),
            'date': forms.DateInput(attrs={
                'type': 'hidden',
                'class': 'form-control',
            }),
            'payment_method': forms.Select(attrs={
                'class': 'form-select',
            }),
            'description': forms.Textarea(attrs={
                'class': 'form-control',
                'rows': 3,
                'placeholder': 'Optional notes about this transaction',
            }),
        }

    def __init__(self, *args, user=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.user = user
        self.fields['description'].required = False
        self.fields['category'].empty_label = 'Select a category'
        self.fields['transaction_type'].choices = [
            ('', 'Select transaction type'),
            *Transaction.TRANSACTION_TYPE_CHOICES,
        ]
        self.fields['payment_method'].choices = [
            ('', 'Select payment method'),
            *Transaction.PAYMENT_METHOD_CHOICES,
        ]

        if user is not None:
            if not self.instance.pk:
                self.instance.user = user
            self.fields['category'].queryset = Category.objects.filter(user=user).order_by(
                'category_type',
                'name',
            )
        else:
            self.fields['category'].queryset = Category.objects.none()

    def clean_title(self):
        title = self.cleaned_data.get('title', '').strip()
        if not title:
            raise forms.ValidationError('Transaction title is required.')
        return title

    def clean_amount(self):
        amount = self.cleaned_data.get('amount')
        if amount is not None and amount <= 0:
            raise forms.ValidationError('Amount must be greater than zero.')
        return amount

    def clean(self):
        cleaned_data = super().clean()
        category = cleaned_data.get('category')
        transaction_type = cleaned_data.get('transaction_type')

        if category and self.user and category.user_id != self.user.id:
            self.add_error('category', 'Selected category does not belong to your account.')

        if category and transaction_type and category.category_type != transaction_type:
            self.add_error(
                'category',
                (
                    f'Selected category is an {category.get_category_type_display().lower()} '
                    f'category and cannot be used for an {transaction_type} transaction.'
                ),
            )

        return cleaned_data


class BudgetForm(forms.ModelForm):
    month = forms.TypedChoiceField(
        choices=MONTH_CHOICES,
        coerce=int,
        widget=forms.Select(attrs={'class': 'form-select'}),
    )

    class Meta:
        model = Budget
        fields = ('category', 'amount', 'month', 'year')
        widgets = {
            'category': forms.Select(attrs={
                'class': 'form-select',
            }),
            'amount': forms.NumberInput(attrs={
                'class': 'form-control',
                'step': '0.01',
                'min': '0.01',
                'placeholder': '0.00',
            }),
            'year': forms.Select(attrs={
                'class': 'form-select',
            }),
        }

    def __init__(self, *args, user=None, **kwargs):
        super().__init__(*args, **kwargs)
        self.user = user
        current_year = timezone.localdate().year

        year_values = sorted(
            set(range(current_year - 2, current_year + 4))
            | ({self.instance.year} if self.instance.pk and self.instance.year else set())
        )
        self.fields['year'] = forms.TypedChoiceField(
            choices=[(y, str(y)) for y in year_values],
            coerce=int,
            widget=forms.Select(attrs={'class': 'form-select'}),
        )

        self.fields['category'].required = False
        self.fields['category'].empty_label = 'Overall Monthly Budget (All Expenses)'

        if user is not None:
            if not self.instance.pk:
                self.instance.user = user
            self.fields['category'].queryset = Category.objects.filter(
                user=user,
                category_type=Category.EXPENSE,
            ).order_by('name')
        else:
            self.fields['category'].queryset = Category.objects.none()

    def clean_amount(self):
        amount = self.cleaned_data.get('amount')
        if amount is not None and amount <= 0:
            raise forms.ValidationError('Budget amount must be greater than zero.')
        return amount

    def clean_month(self):
        month = self.cleaned_data.get('month')
        if month is None or not (1 <= month <= 12):
            raise forms.ValidationError('Month must be between 1 and 12.')
        return month

    def clean_year(self):
        year = self.cleaned_data.get('year')
        if year is None or not (2000 <= year <= 2100):
            raise forms.ValidationError('Please select a valid year.')
        return year

    def clean_category(self):
        category = self.cleaned_data.get('category')
        if category:
            if self.user and category.user_id != self.user.id:
                raise forms.ValidationError('Selected category does not belong to your account.')
            if category.category_type != Category.EXPENSE:
                raise forms.ValidationError('Category-wise budgets can only use expense categories.')
        return category

    def clean(self):
        cleaned_data = super().clean()
        category = cleaned_data.get('category')
        month = cleaned_data.get('month')
        year = cleaned_data.get('year')

        if self.user and month and year:
            duplicate_query = Budget.objects.filter(
                user=self.user,
                month=month,
                year=year,
            ).exclude(pk=self.instance.pk)

            if category is None:
                if duplicate_query.filter(category__isnull=True).exists():
                    raise forms.ValidationError(
                        'An overall monthly budget already exists for the selected month and year.'
                    )
            else:
                if duplicate_query.filter(category=category).exists():
                    self.add_error(
                        'category',
                        f'A budget for "{category.name}" already exists for the selected month and year.',
                    )

        return cleaned_data
