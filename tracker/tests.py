import csv
import io
import json
import re
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.conf import settings
from django.core import mail
from django.core.cache import cache
from django.contrib.auth.models import User
from django.contrib.sessions.models import Session
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from .models import Budget, Category, PasswordResetRequest, Transaction


class AuthenticationTests(TestCase):
    def test_private_pages_require_login(self):
        protected_urls = [
            reverse('dashboard'),
            reverse('transactions'),
            reverse('add_transaction'),
            reverse('categories'),
            reverse('budget'),
            reverse('set_budget'),
            reverse('reports'),
            reverse('export_csv'),
            reverse('profile'),
            reverse('change_password'),
        ]
        for url in protected_urls:
            response = self.client.get(url)
            self.assertEqual(response.status_code, 302)
            self.assertIn(reverse('login'), response.url)

    def test_user_registration_creates_default_categories(self):
        response = self.client.post(reverse('register'), {
            'username': 'aarav',
            'first_name': 'Aarav',
            'last_name': 'Sharma',
            'email': 'aarav@example.com',
            'password1': 'Rupio@123',
            'password2': 'Rupio@123',
        })
        self.assertRedirects(response, reverse('dashboard'))
        self.assertTrue(response.wsgi_request.user.is_authenticated)
        user = User.objects.get(username='aarav')
        self.assertTrue(user.check_password('Rupio@123'))
        self.assertEqual(Category.objects.filter(user=user, category_type=Category.EXPENSE).count(), 8)
        self.assertEqual(Category.objects.filter(user=user, category_type=Category.INCOME).count(), 5)

    def test_duplicate_email_registration_blocked(self):
        User.objects.create_user('firstuser', email='test@example.com', password='Rupio@123')
        response = self.client.post(reverse('register'), {
            'username': 'seconduser',
            'first_name': 'Second',
            'last_name': 'User',
            'email': 'TEST@example.com',
            'password1': 'Rupio@123',
            'password2': 'Rupio@123',
        })
        self.assertEqual(response.status_code, 200)
        self.assertFalse(User.objects.filter(username='seconduser').exists())

    def test_login_logout_profile_and_change_password(self):
        user = User.objects.create_user(
            username='meera',
            first_name='Meera',
            last_name='Nair',
            email='meera@example.com',
            password='OldPassword@123',
        )

        # Invalid login stays on login page
        bad_login = self.client.post(reverse('login'), {
            'username': 'wrong@example.com',
            'password': 'WrongPassword',
        })
        self.assertEqual(bad_login.status_code, 200)

        # Valid login redirects to dashboard
        ok_login = self.client.post(reverse('login'), {
            'username': 'meera@example.com',
            'password': 'OldPassword@123',
        })
        self.assertRedirects(ok_login, reverse('dashboard'))
        self.assertFalse(self.client.session.get_expire_at_browser_close())
        self.assertEqual(int(ok_login.cookies[settings.SESSION_COOKIE_NAME]['max-age']), settings.SESSION_COOKIE_AGE)
        self.assertIn('no-store', ok_login['Cache-Control'])

        # Update profile
        profile_resp = self.client.post(reverse('profile'), {
            'first_name': 'Meera',
            'last_name': 'Menon',
            'email': 'meera.menon@example.com',
        })
        self.assertRedirects(profile_resp, reverse('profile'))
        user.refresh_from_db()
        self.assertEqual(user.last_name, 'Menon')

        # Change password preserves active session
        pwd_resp = self.client.post(reverse('change_password'), {
            'old_password': 'OldPassword@123',
            'new_password1': 'NewPassword@456',
            'new_password2': 'NewPassword@456',
        })
        self.assertRedirects(pwd_resp, reverse('profile'))
        self.assertEqual(self.client.get(reverse('profile')).status_code, 200)

        # Logout requires POST
        self.assertEqual(self.client.get(reverse('logout')).status_code, 405)
        session_key = self.client.session.session_key
        logout_resp = self.client.post(reverse('logout'))
        self.assertRedirects(logout_resp, reverse('login'))
        self.assertFalse(Session.objects.filter(session_key=session_key).exists())
        self.assertIn('no-store', logout_resp['Cache-Control'])

    def test_login_without_remember_me_uses_persistent_database_session(self):
        User.objects.create_user(
            username='emailuser',
            email='emailuser@example.com',
            password='Rupio@123',
        )
        response = self.client.post(reverse('login'), {
            'username': 'emailuser@example.com',
            'password': 'Rupio@123',
        })
        self.assertRedirects(response, reverse('dashboard'))
        session = self.client.session
        self.assertFalse(session.get_expire_at_browser_close())
        self.assertEqual(session.get_expiry_age(), settings.SESSION_COOKIE_AGE)
        self.assertTrue(Session.objects.filter(session_key=session.session_key).exists())
        cookie = response.cookies[settings.SESSION_COOKIE_NAME]
        self.assertTrue(cookie['expires'])
        self.assertEqual(int(cookie['max-age']), settings.SESSION_COOKIE_AGE)
        self.assertTrue(cookie['httponly'])
        self.assertEqual(cookie['samesite'], 'Lax')
        self.assertEqual(cookie['path'], '/')

        protected = self.client.get(reverse('dashboard'))
        self.assertEqual(protected.status_code, 200)
        self.assertIn('no-store', protected['Cache-Control'])

        self.client.post(reverse('logout'))
        bad_password = self.client.post(reverse('login'), {
            'username': 'emailuser@example.com',
            'password': 'wrong-password',
        })
        self.assertEqual(bad_password.status_code, 200)
        self.assertContains(bad_password, 'Email Address')
        self.assertContains(bad_password, 'type="email"')

    def test_session_expiry_renews_at_most_once_per_day(self):
        user = User.objects.create_user('rollinguser', email='rolling@example.com', password='Rupio@123')
        self.client.post(reverse('login'), {'username': user.email, 'password': 'Rupio@123'})
        session_key = self.client.session.session_key
        original_expiry = Session.objects.get(session_key=session_key).expire_date

        with patch('tracker.session_middleware.timezone.now', return_value=timezone.now() + timedelta(hours=12)):
            self.assertEqual(self.client.get(reverse('dashboard')).status_code, 200)
        unchanged_expiry = Session.objects.get(session_key=session_key).expire_date
        self.assertEqual(unchanged_expiry, original_expiry)

        renewal_time = timezone.now() + timedelta(hours=25)
        with patch('tracker.session_middleware.timezone.now', return_value=renewal_time):
            self.assertEqual(self.client.get(reverse('dashboard')).status_code, 200)
        renewed_expiry = Session.objects.get(session_key=session_key).expire_date
        self.assertGreater(renewed_expiry, original_expiry + timedelta(days=1))

    def test_sign_out_all_devices_revokes_each_database_session(self):
        user = User.objects.create_user('alloutuser', email='allout@example.com', password='Rupio@123')
        current_client = Client()
        other_client = Client()
        self.assertTrue(current_client.login(username=user.username, password='Rupio@123'))
        self.assertTrue(other_client.login(username=user.username, password='Rupio@123'))
        current_session_key = current_client.session.session_key
        other_session_key = other_client.session.session_key
        current_client.get(reverse('dashboard'))
        other_client.get(reverse('dashboard'))
        self.assertTrue(Session.objects.filter(session_key=current_session_key).exists())
        self.assertTrue(Session.objects.filter(session_key=other_session_key).exists())

        response = current_client.post(reverse('logout_all_sessions'))
        self.assertRedirects(response, reverse('login'))
        self.assertIn('no-store', response['Cache-Control'])
        self.assertFalse(Session.objects.filter(session_key=current_session_key).exists())
        self.assertFalse(Session.objects.filter(session_key=other_session_key).exists())
        self.assertEqual(current_client.get(reverse('dashboard')).status_code, 302)
        self.assertEqual(other_client.get(reverse('dashboard')).status_code, 302)

    def test_regular_logout_revokes_only_the_current_session(self):
        user = User.objects.create_user('oneoutuser', password='Rupio@123')
        current_client = Client()
        other_client = Client()
        self.assertTrue(current_client.login(username=user.username, password='Rupio@123'))
        self.assertTrue(other_client.login(username=user.username, password='Rupio@123'))
        current_session_key = current_client.session.session_key
        other_session_key = other_client.session.session_key

        current_client.post(reverse('logout'))

        self.assertFalse(Session.objects.filter(session_key=current_session_key).exists())
        self.assertTrue(Session.objects.filter(session_key=other_session_key).exists())
        self.assertEqual(current_client.get(reverse('dashboard')).status_code, 302)
        self.assertEqual(other_client.get(reverse('dashboard')).status_code, 200)

    def test_login_and_register_redirect_authenticated_users_to_dashboard(self):
        user = User.objects.create_user('alreadyin', password='Rupio@123')
        self.client.force_login(user)
        self.assertRedirects(self.client.get(reverse('login')), reverse('dashboard'))
        self.assertRedirects(self.client.get(reverse('register')), reverse('dashboard'))

    def test_expired_database_session_cannot_access_protected_page(self):
        user = User.objects.create_user('expireduser', password='Rupio@123')
        self.assertTrue(self.client.login(username=user.username, password='Rupio@123'))
        session = self.client.session
        session.set_expiry(-1)
        session.save()
        response = self.client.get(reverse('dashboard'))
        self.assertEqual(response.status_code, 302)
        self.assertIn(reverse('login'), response.url)

    def test_logout_endpoints_keep_csrf_protection(self):
        user = User.objects.create_user('csrflogout', password='Rupio@123')
        csrf_client = Client(enforce_csrf_checks=True)
        csrf_client.force_login(user)
        self.assertEqual(csrf_client.post(reverse('logout')).status_code, 403)
        self.assertEqual(csrf_client.post(reverse('logout_all_sessions')).status_code, 403)
        self.assertEqual(csrf_client.get(reverse('dashboard')).status_code, 200)

    def test_ajax_preferences_and_password_change(self):
        user = User.objects.create_user('ajaxuser', password='OldPassword@123')
        self.client.login(username='ajaxuser', password='OldPassword@123')

        preferences = self.client.post(reverse('profile'), {
            'form_action': 'preferences',
            'preferred_currency': 'USD',
            'budget_alerts': 'on',
            'weekly_digest': 'off',
        }, HTTP_X_REQUESTED_WITH='Rupio-AJAX')
        self.assertEqual(preferences.status_code, 200)
        self.assertTrue(preferences.json()['success'])
        account_preferences = user.account_preferences
        self.assertEqual(account_preferences.preferred_currency, 'USD')
        self.assertTrue(account_preferences.budget_alerts)
        self.assertFalse(account_preferences.weekly_digest)

        password = self.client.post(reverse('change_password'), {
            'old_password': 'OldPassword@123',
            'new_password1': 'NewPassword@456',
            'new_password2': 'NewPassword@456',
        }, HTTP_X_REQUESTED_WITH='Rupio-AJAX')
        self.assertEqual(password.status_code, 200)
        self.assertTrue(password.json()['success'])
        user.refresh_from_db()
        self.assertTrue(user.check_password('NewPassword@456'))

    def test_ajax_post_still_requires_csrf(self):
        user = User.objects.create_user('csrfuser', password='Password@123')
        expense = Category.objects.create(user=user, name='Food', category_type=Category.EXPENSE)
        csrf_client = Client(enforce_csrf_checks=True)
        csrf_client.login(username='csrfuser', password='Password@123')
        csrf_client.get(reverse('transactions'))
        payload = {
            'title': 'Protected post',
            'category': expense.pk,
            'amount': '12.00',
            'transaction_type': Transaction.EXPENSE,
            'date': timezone.localdate().isoformat(),
            'payment_method': Transaction.CASH,
        }
        denied = csrf_client.post(
            reverse('add_transaction'), payload,
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertEqual(denied.status_code, 403)

        allowed = csrf_client.post(
            reverse('add_transaction'), payload,
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
            HTTP_X_CSRFTOKEN=csrf_client.cookies['csrftoken'].value,
        )
        self.assertEqual(allowed.status_code, 200)
        self.assertTrue(allowed.json()['success'])


class TransactionAndCategoryTests(TestCase):
    def setUp(self):
        self.user1 = User.objects.create_user('user1', password='Password@123')
        self.user2 = User.objects.create_user('user2', password='Password@123')
        self.income_cat = Category.objects.create(user=self.user1, name='Salary', category_type=Category.INCOME)
        self.expense_cat = Category.objects.create(user=self.user1, name='Food', category_type=Category.EXPENSE)
        self.user2_cat = Category.objects.create(user=self.user2, name='Travel', category_type=Category.EXPENSE)
        self.client.login(username='user1', password='Password@123')

    def test_transaction_creation_validation_and_dashboard_totals(self):
        today = timezone.localdate()

        # Create valid income & expense
        self.assertRedirects(
            self.client.post(reverse('add_transaction'), {
                'title': 'Monthly Salary',
                'category': self.income_cat.id,
                'amount': '50000.00',
                'transaction_type': Transaction.INCOME,
                'date': today.isoformat(),
                'payment_method': Transaction.BANK_TRANSFER,
            }),
            reverse('transactions'),
        )
        self.assertRedirects(
            self.client.post(reverse('add_transaction'), {
                'title': 'Lunch',
                'category': self.expense_cat.id,
                'amount': '450.00',
                'transaction_type': Transaction.EXPENSE,
                'date': today.isoformat(),
                'payment_method': Transaction.UPI,
            }),
            reverse('transactions'),
        )

        # Mismatched category type rejected
        bad_type = self.client.post(reverse('add_transaction'), {
            'title': 'Invalid',
            'category': self.income_cat.id,
            'amount': '100.00',
            'transaction_type': Transaction.EXPENSE,
            'date': today.isoformat(),
            'payment_method': Transaction.CASH,
        })
        self.assertEqual(bad_type.status_code, 200)

        # Another user's category rejected
        bad_owner = self.client.post(reverse('add_transaction'), {
            'title': 'Cross User',
            'category': self.user2_cat.id,
            'amount': '100.00',
            'transaction_type': Transaction.EXPENSE,
            'date': today.isoformat(),
            'payment_method': Transaction.CASH,
        })
        self.assertEqual(bad_owner.status_code, 200)
        self.assertEqual(Transaction.objects.filter(user=self.user1).count(), 2)

        # Dashboard totals match
        dash = self.client.get(reverse('dashboard'))
        self.assertEqual(dash.context['total_income'], Decimal('50000.00'))
        self.assertEqual(dash.context['total_expenses'], Decimal('450.00'))
        self.assertEqual(dash.context['available_balance'], Decimal('49550.00'))

    def test_ajax_transaction_creation_validation_and_payment_filter(self):
        today = timezone.localdate()
        valid_payload = {
            'title': 'AJAX salary',
            'category': self.income_cat.pk,
            'amount': '1250.00',
            'transaction_type': Transaction.INCOME,
            'date': today.isoformat(),
            'payment_method': Transaction.BANK_TRANSFER,
        }
        response = self.client.post(
            reverse('add_transaction'),
            valid_payload,
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['success'])
        transaction_id = response.json()['data']['id']
        self.assertEqual(Transaction.objects.filter(user=self.user1).count(), 1)

        edited = self.client.post(
            reverse('edit_transaction', args=[transaction_id]),
            {**valid_payload, 'title': 'Updated AJAX salary', 'amount': '1400.00'},
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertTrue(edited.json()['success'])
        self.assertEqual(Transaction.objects.get(pk=transaction_id).amount, Decimal('1400.00'))

        invalid_payload = {**valid_payload, 'amount': '0'}
        invalid = self.client.post(
            reverse('add_transaction'),
            invalid_payload,
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn('amount', invalid.json()['errors'])

        filtered = self.client.get(reverse('transactions'), {'payment_method': Transaction.BANK_TRANSFER})
        self.assertEqual(len(filtered.context['transactions']), 1)
        self.assertEqual(filtered.context['selected_payment_method'], Transaction.BANK_TRANSFER)

    def test_ajax_transaction_delete_can_be_undone_and_finalized(self):
        tx = Transaction.objects.create(
            user=self.user1,
            category=self.expense_cat,
            title='Undo me',
            amount=Decimal('50.00'),
            transaction_type=Transaction.EXPENSE,
            date=timezone.localdate(),
            payment_method=Transaction.CASH,
        )
        delete = self.client.post(
            reverse('delete_transaction', args=[tx.pk]),
            HTTP_X_REQUESTED_WITH='Rupio-Delete-Transaction',
        )
        self.assertEqual(delete.status_code, 200)
        self.assertFalse(Transaction.objects.filter(pk=tx.pk).exists())
        self.assertTrue(Transaction.all_objects.filter(pk=tx.pk, deleted_at__isnull=False).exists())

        undo = self.client.post(delete.json()['undo_url'], HTTP_X_REQUESTED_WITH='Rupio-Undo-Transaction')
        self.assertEqual(undo.status_code, 200)
        self.assertTrue(Transaction.objects.filter(pk=tx.pk).exists())

        delete_again = self.client.post(
            reverse('delete_transaction', args=[tx.pk]),
            HTTP_X_REQUESTED_WITH='Rupio-Delete-Transaction',
        )
        finalize_url = delete_again.json()['finalize_url']
        tx.refresh_from_db()
        tx.deleted_at = timezone.now() - timedelta(seconds=9)
        tx.save(update_fields=['deleted_at'])
        finalized = self.client.post(finalize_url, HTTP_X_REQUESTED_WITH='Rupio-Finalize-Transaction')
        self.assertTrue(finalized.json()['deleted'])
        self.assertFalse(Transaction.all_objects.filter(pk=tx.pk).exists())

    def test_transaction_ownership_and_pagination(self):
        today = timezone.localdate()
        for i in range(12):
            Transaction.objects.create(
                user=self.user1,
                category=self.expense_cat,
                title=f'Item {i}',
                amount=Decimal('100.00'),
                transaction_type=Transaction.EXPENSE,
                date=today - timedelta(days=i),
                payment_method=Transaction.CASH,
            )

        page1 = self.client.get(reverse('transactions'))
        page2 = self.client.get(reverse('transactions') + '?page=2')
        self.assertEqual(len(page1.context['transactions']), 10)
        self.assertEqual(len(page2.context['transactions']), 2)

        # User 2 cannot edit or delete User 1 transaction
        tx = Transaction.objects.filter(user=self.user1).first()
        self.client.login(username='user2', password='Password@123')
        self.assertEqual(self.client.get(reverse('edit_transaction', args=[tx.pk])).status_code, 404)
        self.assertEqual(self.client.post(reverse('delete_transaction', args=[tx.pk])).status_code, 404)

    def test_category_validation_and_delete_protection(self):
        # Duplicate category prevented
        dup = self.client.post(reverse('add_category'), {
            'name': 'food',
            'category_type': Category.EXPENSE,
        })
        self.assertEqual(dup.status_code, 200)
        self.assertEqual(Category.objects.filter(user=self.user1, name__iexact='food').count(), 1)

        # Category linked to transaction cannot change type or be deleted
        Transaction.objects.create(
            user=self.user1,
            category=self.expense_cat,
            title='Snacks',
            amount=Decimal('80.00'),
            transaction_type=Transaction.EXPENSE,
            date=timezone.localdate(),
            payment_method=Transaction.CASH,
        )
        type_change = self.client.post(reverse('edit_category', args=[self.expense_cat.pk]), {
            'name': 'Food',
            'category_type': Category.INCOME,
        })
        self.assertEqual(type_change.status_code, 200)
        self.expense_cat.refresh_from_db()
        self.assertEqual(self.expense_cat.category_type, Category.EXPENSE)

        self.client.post(reverse('delete_category', args=[self.expense_cat.pk]))
        self.assertTrue(Category.objects.filter(pk=self.expense_cat.pk).exists())

        # Unused category can be deleted
        self.client.post(reverse('delete_category', args=[self.income_cat.pk]))
        self.assertFalse(Category.objects.filter(pk=self.income_cat.pk).exists())

    def test_ajax_category_create_edit_delete_and_protection(self):
        created = self.client.post(reverse('add_category'), {
            'name': 'Travel',
            'category_type': Category.EXPENSE,
        }, HTTP_X_REQUESTED_WITH='Rupio-AJAX')
        self.assertTrue(created.json()['success'])
        category_id = created.json()['data']['id']

        edited = self.client.post(reverse('edit_category', args=[category_id]), {
            'name': 'Trips',
            'category_type': Category.EXPENSE,
        }, HTTP_X_REQUESTED_WITH='Rupio-AJAX')
        self.assertTrue(edited.json()['success'])
        self.assertEqual(Category.objects.get(pk=category_id).name, 'Trips')

        Transaction.objects.create(
            user=self.user1,
            category=self.expense_cat,
            title='Linked transaction',
            amount=Decimal('10.00'),
            transaction_type=Transaction.EXPENSE,
            date=timezone.localdate(),
            payment_method=Transaction.CASH,
        )
        linked = self.client.post(reverse('delete_category', args=[self.expense_cat.pk]),
                                  HTTP_X_REQUESTED_WITH='Rupio-AJAX')
        self.assertEqual(linked.status_code, 409)
        self.assertFalse(linked.json()['success'])

        deleted = self.client.post(reverse('delete_category', args=[category_id]),
                                   HTTP_X_REQUESTED_WITH='Rupio-AJAX')
        self.assertTrue(deleted.json()['success'])
        self.assertFalse(Category.objects.filter(pk=category_id).exists())


class BudgetAndReportTests(TestCase):
    def setUp(self):
        self.user1 = User.objects.create_user('riya', password='Password@123')
        self.user2 = User.objects.create_user('kabir', password='Password@123')
        self.inc_cat = Category.objects.create(user=self.user1, name='Salary', category_type=Category.INCOME)
        self.food_cat = Category.objects.create(user=self.user1, name='Food', category_type=Category.EXPENSE)
        self.u2_cat = Category.objects.create(user=self.user2, name='Secret', category_type=Category.EXPENSE)
        self.client.login(username='riya', password='Password@123')

    def test_budget_calculations_and_duplicate_prevention(self):
        today = timezone.localdate()

        # Set overall and category budget
        self.client.post(reverse('set_budget'), {
            'category': '',
            'month': str(today.month),
            'year': str(today.year),
            'amount': '10000.00',
        })
        self.client.post(reverse('set_budget'), {
            'category': str(self.food_cat.pk),
            'month': str(today.month),
            'year': str(today.year),
            'amount': '3000.00',
        })

        # Updating existing overall budget updates instead of duplicating
        self.client.post(reverse('set_budget'), {
            'category': '',
            'month': str(today.month),
            'year': str(today.year),
            'amount': '8000.00',
        })
        self.assertEqual(Budget.objects.filter(user=self.user1).count(), 2)

        # Add income (should be excluded) and expense exceeding Food budget
        Transaction.objects.create(
            user=self.user1,
            category=self.inc_cat,
            title='Paycheck',
            amount=Decimal('40000.00'),
            transaction_type=Transaction.INCOME,
            date=today,
            payment_method=Transaction.BANK_TRANSFER,
        )
        Transaction.objects.create(
            user=self.user1,
            category=self.food_cat,
            title='Dining',
            amount=Decimal('4000.00'),
            transaction_type=Transaction.EXPENSE,
            date=today,
            payment_method=Transaction.UPI,
        )

        budget_resp = self.client.get(reverse('budget'))
        overall = budget_resp.context['overall_summary']
        self.assertEqual(overall['spent_amount'], Decimal('4000.00'))
        self.assertEqual(overall['remaining'], Decimal('4000.00'))
        self.assertEqual(overall['percentage'], 50.0)

        food_item = budget_resp.context['category_budget_items'][0]
        self.assertTrue(food_item['is_exceeded'])
        self.assertEqual(food_item['exceeded_amount'], Decimal('1000.00'))

    def test_ajax_budget_create_edit_delete_and_validation(self):
        today = timezone.localdate()
        payload = {
            'category': self.food_cat.pk,
            'amount': '2500.00',
            'month': str(today.month),
            'year': str(today.year),
        }
        created = self.client.post(
            reverse('set_budget'), payload,
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertEqual(created.status_code, 200)
        self.assertTrue(created.json()['success'])
        budget_id = created.json()['data']['id']

        invalid = self.client.post(
            reverse('set_budget'), {**payload, 'amount': '0'},
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn('amount', invalid.json()['errors'])

        updated = self.client.post(
            reverse('set_budget'), {**payload, 'amount': '3200.00', 'budget_id': budget_id},
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertTrue(updated.json()['success'])
        self.assertEqual(Budget.objects.get(pk=budget_id).amount, Decimal('3200.00'))

        deleted = self.client.post(
            reverse('delete_budget', args=[budget_id]),
            HTTP_X_REQUESTED_WITH='Rupio-AJAX',
        )
        self.assertTrue(deleted.json()['success'])
        self.assertFalse(Budget.objects.filter(pk=budget_id).exists())

    def test_reports_and_csv_export_permissions(self):
        Transaction.objects.create(
            user=self.user1,
            category=self.inc_cat,
            title='Salary',
            amount=Decimal('30000.00'),
            transaction_type=Transaction.INCOME,
            date=date(2026, 2, 1),
            payment_method=Transaction.BANK_TRANSFER,
        )
        Transaction.objects.create(
            user=self.user1,
            category=self.food_cat,
            title='Groceries',
            amount=Decimal('2500.00'),
            transaction_type=Transaction.EXPENSE,
            date=date(2026, 2, 5),
            payment_method=Transaction.UPI,
        )
        Transaction.objects.create(
            user=self.user2,
            category=self.u2_cat,
            title='Kabir Private',
            amount=Decimal('9000.00'),
            transaction_type=Transaction.EXPENSE,
            date=date(2026, 2, 5),
            payment_method=Transaction.CASH,
        )

        report_resp = self.client.get(reverse('reports') + '?year=2026')
        self.assertEqual(report_resp.status_code, 200)
        self.assertEqual(report_resp.context['total_income'], Decimal('30000.00'))
        self.assertEqual(report_resp.context['total_expenses'], Decimal('2500.00'))
        self.assertEqual(report_resp.context['available_balance'], Decimal('27500.00'))
        self.assertNotIn('Kabir Private', report_resp.content.decode())

        # Chart json_script payload check
        m_match = re.search(
            r'<script id="monthly-chart-data" type="application/json">(.*?)</script>',
            report_resp.content.decode(),
        )
        m_data = json.loads(m_match.group(1))
        self.assertEqual(m_data['income'][1], 30000.0)
        self.assertEqual(m_data['expense'][1], 2500.0)

        # CSV export contains only user1's filtered transactions
        csv_resp = self.client.get(reverse('export_csv') + '?transaction_type=expense')
        self.assertEqual(csv_resp.status_code, 200)
        self.assertIn('rupio_transactions.csv', csv_resp['Content-Disposition'])
        csv_text = csv_resp.content.decode('utf-8-sig')
        rows = list(csv.reader(io.StringIO(csv_text)))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1][1], 'Groceries')
        self.assertNotIn('Kabir Private', csv_text)

    def test_delete_budget_ownership_and_deletion(self):
        today = timezone.localdate()
        own_budget = Budget.objects.create(
            user=self.user1,
            category=self.food_cat,
            month=today.month,
            year=today.year,
            amount=Decimal('3500.00'),
        )
        other_budget = Budget.objects.create(
            user=self.user2,
            category=self.u2_cat,
            month=today.month,
            year=today.year,
            amount=Decimal('5000.00'),
        )

        # User1 cannot view or delete User2's budget
        self.assertEqual(self.client.get(reverse('delete_budget', args=[other_budget.pk])).status_code, 404)
        self.assertEqual(self.client.post(reverse('delete_budget', args=[other_budget.pk])).status_code, 404)
        self.assertTrue(Budget.objects.filter(pk=other_budget.pk).exists())

        # GET confirmation page renders glass modal fragment
        get_resp = self.client.get(reverse('delete_budget', args=[own_budget.pk]))
        self.assertEqual(get_resp.status_code, 200)
        self.assertContains(get_resp, 'data-glass-modal-fragment')

        # POST deletes own budget and redirects to budget view
        post_resp = self.client.post(reverse('delete_budget', args=[own_budget.pk]))
        self.assertEqual(post_resp.status_code, 302)
        self.assertFalse(Budget.objects.filter(pk=own_budget.pk).exists())

    def test_global_glass_modal_fragments_and_profile_templates(self):
        today = timezone.localdate()
        tx = Transaction.objects.create(
            user=self.user1,
            category=self.food_cat,
            title='Lunch',
            amount=Decimal('250.00'),
            transaction_type=Transaction.EXPENSE,
            date=today,
            payment_method=Transaction.UPI,
        )
        budget = Budget.objects.create(
            user=self.user1,
            category=None,
            month=today.month,
            year=today.year,
            amount=Decimal('10000.00'),
        )

        modal_urls = [
            reverse('add_transaction'),
            reverse('edit_transaction', args=[tx.pk]),
            reverse('add_category'),
            reverse('edit_category', args=[self.food_cat.pk]),
            reverse('delete_category', args=[self.food_cat.pk]),
            reverse('set_budget'),
            reverse('delete_budget', args=[budget.pk]),
            reverse('change_password'),
        ]
        for url in modal_urls:
            resp = self.client.get(url)
            self.assertEqual(resp.status_code, 200, f'Expected 200 for {url}')
            self.assertContains(resp, 'data-glass-modal-fragment')
            self.assertContains(resp, 'rupioGlassModalOverlay')

        self.assertRedirects(
            self.client.get(reverse('delete_transaction', args=[tx.pk])),
            reverse('transactions'),
        )

        profile_resp = self.client.get(reverse('profile'))
        self.assertEqual(profile_resp.status_code, 200)
        for template_id in (
            'profileEditModalTemplate',
            'profilePreferencesModalTemplate',
            'profileDeleteModalTemplate',
            'rupioSignOutModalTemplate',
        ):
            self.assertContains(profile_resp, template_id)

        # Invalid profile update keeps errors inside the edit modal template
        invalid_resp = self.client.post(reverse('profile'), {
            'form_action': 'profile',
            'first_name': 'Nikhil',
            'last_name': 'Rathod',
            'email': 'not-an-email',
        })
        self.assertEqual(invalid_resp.status_code, 200)
        self.assertContains(invalid_resp, 'data-auto-open-modal="true"')
        self.assertContains(invalid_resp, 'data-has-errors="true"')


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class PasswordResetFlowTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            username='reset-user', email='reset@example.com',
            first_name='Riya', password='OldSecurePass!234',
        )

    def start_flow(self, email='reset@example.com'):
        response = self.client.post(reverse('password_reset'), data=json.dumps({'email': email}), content_type='application/json')
        return response

    def test_forgot_password_alerts_for_unknown_email_and_validates_format(self):
        invalid = self.client.post(reverse('password_reset'), data=json.dumps({'email': 'bad'}), content_type='application/json')
        self.assertEqual(invalid.status_code, 400)
        unknown = self.start_flow('nobody@example.com')
        self.assertEqual(unknown.status_code, 404)
        self.assertIn('No account is registered', unknown.json()['message'])
        known_client = Client(REMOTE_ADDR='127.0.0.2')
        known = known_client.post(reverse('password_reset'), data=json.dumps({'email': self.user.email}), content_type='application/json')
        self.assertEqual(known.status_code, 200)
        self.assertTrue(known.json()['ok'])

    def test_complete_reset_flow_and_single_use(self):
        previously_signed_in = Client()
        self.assertTrue(previously_signed_in.login(username=self.user.username, password='OldSecurePass!234'))
        self.assertEqual(previously_signed_in.get(reverse('dashboard')).status_code, 200)
        response = self.start_flow()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)
        flow = PasswordResetRequest.objects.get(user=self.user)
        body = mail.outbox[0].body
        code = re.search(r'\b(\d{6})\b', body).group(1)
        self.assertNotIn(code, flow.otp_hash)

        wrong = self.client.post(reverse('verify_otp'), data=json.dumps({'code': '000000' if code != '000000' else '999999'}), content_type='application/json')
        self.assertEqual(wrong.status_code, 400)
        verified = self.client.post(reverse('verify_otp'), data=json.dumps({'code': code}), content_type='application/json')
        self.assertEqual(verified.status_code, 200)

        mismatch = self.client.post(reverse('reset_password'), data=json.dumps({'password': 'Long!Passphrase934', 'confirm_password': 'not-matching'}), content_type='application/json')
        self.assertEqual(mismatch.status_code, 400)
        weak = self.client.post(reverse('reset_password'), data=json.dumps({'password': 'password', 'confirm_password': 'password'}), content_type='application/json')
        self.assertEqual(weak.status_code, 400)
        new_password = 'Long!Passphrase934'
        completed = self.client.post(reverse('reset_password'), data=json.dumps({'password': new_password, 'confirm_password': new_password}), content_type='application/json')
        self.assertEqual(completed.status_code, 200)
        self.assertTrue(User.objects.get(pk=self.user.pk).check_password(new_password))
        self.assertFalse(User.objects.get(pk=self.user.pk).check_password('OldSecurePass!234'))
        self.assertEqual(previously_signed_in.get(reverse('dashboard')).status_code, 302)
        self.assertEqual(self.client.post(reverse('reset_password'), data=json.dumps({'password': new_password, 'confirm_password': new_password}), content_type='application/json').status_code, 403)

        login_response = self.client.post(reverse('login'), {'username': 'reset@example.com', 'password': new_password})
        self.assertEqual(login_response.status_code, 302)

    def test_expired_code_and_attempt_limit(self):
        self.start_flow()
        flow = PasswordResetRequest.objects.get(user=self.user)
        flow.expires_at = timezone.now() - timedelta(seconds=1)
        flow.save(update_fields=['expires_at'])
        expired = self.client.post(reverse('verify_otp'), data=json.dumps({'code': '123456'}), content_type='application/json')
        self.assertEqual(expired.status_code, 400)
        self.assertEqual(PasswordResetRequest.objects.get(pk=flow.pk).attempts, 1)

        fresh_client = Client()
        response = fresh_client.post(reverse('password_reset'), data=json.dumps({'email': self.user.email}), content_type='application/json')
        self.assertEqual(response.status_code, 429)

    def test_resend_cooldown_and_attempt_limit(self):
        self.start_flow()
        flow = PasswordResetRequest.objects.get(user=self.user)
        first_code = re.search(r'\b(\d{6})\b', mail.outbox[0].body).group(1)
        flow.expires_at = timezone.now() + timedelta(minutes=4) - timedelta(seconds=61)
        flow.save(update_fields=['expires_at'])
        resend = self.client.post(reverse('verify_otp'), data=json.dumps({'action': 'resend'}), content_type='application/json')
        self.assertEqual(resend.status_code, 200)
        self.assertEqual(len(mail.outbox), 2)
        current = PasswordResetRequest.objects.get(pk=flow.pk)
        self.assertNotEqual(first_code, re.search(r'\b(\d{6})\b', mail.outbox[1].body).group(1))

        current_code = re.search(r'\b(\d{6})\b', mail.outbox[1].body).group(1)
        wrong_code = '000000' if current_code != '000000' else '999999'
        for _ in range(5):
            rejected = self.client.post(reverse('verify_otp'), data=json.dumps({'code': wrong_code}), content_type='application/json')
            self.assertEqual(rejected.status_code, 400)
        current.refresh_from_db()
        self.assertEqual(current.attempts, 5)
        locked = self.client.post(reverse('verify_otp'), data=json.dumps({'code': current_code}), content_type='application/json')
        self.assertEqual(locked.status_code, 400)

