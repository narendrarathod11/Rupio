from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.sessions.models import Session
from django.test import TestCase
from django.urls import reverse

from tracker.models import Category, Transaction
from .models import AuditLog, DefaultCategory


class AdminPanelAccessTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='regular', password='secret12345')
        self.staff = User.objects.create_user(username='staff', password='secret12345', is_staff=True)
        self.admin = User.objects.create_superuser(username='root', email='root@example.test', password='secret12345')

    def test_panel_redirects_anonymous_and_denies_regular_users(self):
        response = self.client.get(reverse('adminpanel:overview'))
        self.assertEqual(response.status_code, 302)
        self.assertIn('/control/login/', response.url)
        self.client.force_login(self.user)
        self.assertEqual(self.client.get(reverse('adminpanel:overview')).status_code, 403)

    def test_staff_can_view_dashboard_but_not_superuser_actions(self):
        self.client.force_login(self.staff)
        self.assertEqual(self.client.get(reverse('adminpanel:overview')).status_code, 200)
        self.assertEqual(self.client.post(reverse('adminpanel:user_action', args=[self.user.pk]), {'action': 'deactivate'}).status_code, 403)

    def test_superuser_can_render_all_admin_sections(self):
        category = Category.objects.create(user=self.user, name='Pay', category_type=Category.INCOME)
        tx = Transaction.objects.create(user=self.user, category=category, title='Salary', amount='100.00', transaction_type='income', payment_method='cash')
        self.client.force_login(self.admin)
        paths = [
            reverse('adminpanel:overview'), reverse('adminpanel:users'),
            reverse('adminpanel:user_detail', args=[self.user.pk]), reverse('adminpanel:transactions'),
            reverse('adminpanel:transaction_detail', args=[tx.pk]), reverse('adminpanel:categories'),
            reverse('adminpanel:logs'),
        ]
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 200)

    def test_superuser_can_update_category_status_and_user_self_protection(self):
        item = DefaultCategory.objects.create(name='Custom', category_type='expense')
        self.client.force_login(self.admin)
        response = self.client.post(reverse('adminpanel:category_action', args=[item.pk]), {'action': 'toggle'})
        self.assertEqual(response.status_code, 200)
        item.refresh_from_db()
        self.assertFalse(item.is_active)
        response = self.client.post(reverse('adminpanel:user_action', args=[self.admin.pk]), {'action': 'deactivate'})
        self.assertEqual(response.status_code, 400)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.is_active)

    def test_custom_login_rejects_regular_accounts_and_accepts_staff(self):
        response = self.client.post(reverse('adminpanel:login'), {'username': 'regular', 'password': 'secret12345'})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(AuditLog.objects.filter(action='admin_login_failed').exists())
        response = self.client.post(reverse('adminpanel:login'), {'username': 'staff', 'password': 'secret12345'})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, reverse('adminpanel:overview'))
        self.assertTrue(AuditLog.objects.filter(action='admin_login').exists())

    def test_admin_login_keeps_shorter_persistent_session(self):
        response = self.client.post(reverse('adminpanel:login'), {'username': 'staff', 'password': 'secret12345'})
        self.assertEqual(response.status_code, 302)
        self.assertFalse(self.client.session.get_expire_at_browser_close())
        self.assertEqual(int(response.cookies[settings.SESSION_COOKIE_NAME]['max-age']), settings.ADMIN_SESSION_COOKIE_AGE)
        self.assertIn('no-store', response['Cache-Control'])

    def test_admin_logout_requires_post_and_clears_session(self):
        self.client.force_login(self.staff)
        session_key = self.client.session.session_key
        self.assertEqual(self.client.get(reverse('adminpanel:logout')).status_code, 405)
        response = self.client.post(reverse('adminpanel:logout'))
        self.assertRedirects(response, reverse('adminpanel:login'))
        self.assertIn('no-store', response['Cache-Control'])
        self.assertFalse(Session.objects.filter(session_key=session_key).exists())

    def test_filtered_transaction_csv_is_audited_and_safe(self):
        category = Category.objects.create(user=self.user, name='Income', category_type=Category.INCOME)
        Transaction.objects.create(user=self.user, category=category, title='=SUM(1,1)', amount='250.00', transaction_type='income', payment_method='cash')
        self.client.force_login(self.admin)
        response = self.client.get(reverse('adminpanel:transactions'), {'q': '=SUM', 'export': 'csv'})
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"'=SUM(1,1)", response.content)
        self.assertTrue(AuditLog.objects.filter(action='transactions_exported').exists())
