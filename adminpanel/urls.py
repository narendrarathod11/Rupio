from django.urls import path

from . import views

app_name = 'adminpanel'

urlpatterns = [
    path('login/', views.login_view, name='login'),
    path('logout/', views.logout_view, name='logout'),
    path('search/', views.global_search, name='search'),
    path('', views.overview, name='overview'),
    path('users/', views.users_view, name='users'),
    path('users/add/', views.user_create, name='user_create'),
    path('users/<int:user_id>/', views.user_detail, name='user_detail'),
    path('users/<int:user_id>/edit/', views.user_edit, name='user_edit'),
    path('users/<int:user_id>/action/', views.user_action, name='user_action'),
    path('transactions/', views.transactions_view, name='transactions'),
    path('transactions/<int:transaction_id>/', views.transaction_detail, name='transaction_detail'),
    path('categories/', views.categories_view, name='categories'),
    path('categories/<int:category_id>/action/', views.category_action, name='category_action'),
    path('logs/', views.logs_view, name='logs'),
    path('logs/<int:log_id>/', views.log_detail, name='log_detail'),
]
