from django.urls import path

from . import views
from . import password_reset

urlpatterns = [
    path('', views.dashboard_view, name='dashboard'),
    path('transactions/', views.transaction_list, name='transactions'),
    path('transactions/add/', views.add_transaction, name='add_transaction'),
    path('transactions/edit/<int:pk>/', views.edit_transaction, name='edit_transaction'),
    path('transactions/delete/<int:pk>/', views.delete_transaction, name='delete_transaction'),
    path('transactions/undo-delete/<int:pk>/', views.undo_transaction_delete, name='undo_transaction_delete'),
    path('transactions/finalize-delete/<int:pk>/', views.finalize_transaction_delete, name='finalize_transaction_delete'),
    path('categories/', views.category_list, name='categories'),
    path('categories/add/', views.add_category, name='add_category'),
    path('categories/edit/<int:pk>/', views.edit_category, name='edit_category'),
    path('categories/delete/<int:pk>/', views.delete_category, name='delete_category'),
    path('budget/', views.budget_view, name='budget'),
    path('budget/set/', views.set_budget, name='set_budget'),
    path('budget/delete/<int:pk>/', views.delete_budget, name='delete_budget'),
    path('reports/', views.reports_view, name='reports'),
    path('reports/export/', views.export_transactions_csv, name='export_csv'),
    path('register/', views.register_view, name='register'),
    path('login/', views.login_view, name='login'),
    path('forgot-password/', password_reset.forgot_password_view, name='password_reset'),
    path('verify-otp/', password_reset.verify_otp_view, name='verify_otp'),
    path('reset-password/', password_reset.reset_password_view, name='reset_password'),
    path('logout/', views.logout_view, name='logout'),
    path('logout/all-devices/', views.logout_all_sessions_view, name='logout_all_sessions'),
    path('profile/', views.profile_view, name='profile'),
    path('profile/export-data/', views.export_account_data, name='export_account_data'),
    path('profile/delete-account/', views.delete_account_view, name='delete_account'),
    path('change-password/', views.change_password_view, name='change_password'),
]
