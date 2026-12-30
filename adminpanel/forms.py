from django import forms
from django.contrib.auth.forms import AuthenticationForm
from django.contrib.auth.models import User

from tracker.forms import RegisterForm
from tracker.category_icons import category_icon_for_name
from tracker.models import AccountPreferences

from .models import DefaultCategory


class AdminLoginForm(AuthenticationForm):
    username = forms.CharField(widget=forms.TextInput(attrs={'class': 'form-control', 'autocomplete': 'username', 'placeholder': 'Username'}))
    password = forms.CharField(widget=forms.PasswordInput(attrs={'class': 'form-control', 'autocomplete': 'current-password', 'placeholder': 'Password'}))

    def confirm_login_allowed(self, user):
        if not (user.is_staff or user.is_superuser):
            raise forms.ValidationError('This account does not have administration access.', code='no_admin_access')
        super().confirm_login_allowed(user)


class AdminUserForm(forms.ModelForm):
    phone = forms.CharField(max_length=30, required=False, label='Mobile number')

    class Meta:
        model = User
        fields = ('username', 'first_name', 'last_name', 'email', 'is_active', 'is_staff')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.order_fields(('username', 'email', 'first_name', 'last_name', 'phone', 'is_active', 'is_staff'))
        self.fields['is_active'].widget.attrs.update({'class': 'admin-account-checkbox'})
        self.fields['is_staff'].widget.attrs.update({'class': 'admin-account-checkbox'})
        preferences = getattr(self.instance, 'account_preferences', None)
        self.fields['phone'].initial = getattr(preferences, 'phone', '')

    def clean_email(self):
        email = self.cleaned_data.get('email', '').strip().lower()
        if email and User.objects.filter(email__iexact=email).exclude(pk=self.instance.pk).exists():
            raise forms.ValidationError('An account with this email address already exists.')
        return email

    def save(self, commit=True):
        user = super().save(commit=commit)
        if commit:
            preferences, _ = AccountPreferences.objects.get_or_create(user=user)
            preferences.phone = self.cleaned_data.get('phone', '').strip()
            preferences.save(update_fields=['phone'])
        return user


class AdminUserCreateForm(RegisterForm):
    is_active = forms.BooleanField(required=False, initial=True, label='Account active')
    is_staff = forms.BooleanField(required=False, label='Staff access')

    class Meta(RegisterForm.Meta):
        fields = ('username', 'full_name', 'email', 'phone', 'password1', 'password2', 'is_active', 'is_staff')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['is_active'].widget.attrs.update({'class': 'admin-account-checkbox'})
        self.fields['is_staff'].widget.attrs.update({'class': 'admin-account-checkbox'})


class DefaultCategoryForm(forms.ModelForm):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if not self.is_bound and not self.instance.pk:
            self.initial.setdefault('category_type', 'expense')

    class Meta:
        model = DefaultCategory
        fields = ('name', 'category_type', 'icon', 'description', 'is_active')
        widgets = {
            'name': forms.TextInput(attrs={'placeholder': 'e.g. Salary, Food'}),
            'category_type': forms.Select(),
            'icon': forms.TextInput(attrs={'placeholder': 'bi-tag', 'readonly': True, 'aria-live': 'polite'}),
            'description': forms.TextInput(attrs={'placeholder': 'Short description (optional)'}),
        }

    def clean_icon(self):
        return category_icon_for_name(
            self.cleaned_data.get('name', ''),
            self.cleaned_data.get('category_type', 'expense'),
        )

    def clean(self):
        cleaned = super().clean()
        name = cleaned.get('name', '').strip()
        category_type = cleaned.get('category_type')
        qs = DefaultCategory.objects.filter(name__iexact=name, category_type=category_type)
        if self.instance.pk:
            qs = qs.exclude(pk=self.instance.pk)
        if name and category_type and qs.exists():
            raise forms.ValidationError('A default category with this name and type already exists.')
        cleaned['name'] = name
        return cleaned


class UserFilterForm(forms.Form):
    q = forms.CharField(required=False)
    status = forms.ChoiceField(required=False, choices=[('', 'All statuses'), ('active', 'Active'), ('inactive', 'Inactive')])
    role = forms.ChoiceField(required=False, choices=[('', 'All roles'), ('user', 'User'), ('staff', 'Staff')])
    joined_from = forms.DateField(required=False, widget=forms.DateInput(attrs={'type': 'date'}))
    joined_to = forms.DateField(required=False, widget=forms.DateInput(attrs={'type': 'date'}))
