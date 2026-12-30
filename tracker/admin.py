from django.contrib import admin

from .models import Budget, Category, Transaction


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ('name', 'category_type', 'user', 'created_at')
    search_fields = ('name', 'user__username')
    list_filter = ('category_type',)


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = (
        'title',
        'user',
        'category',
        'transaction_type',
        'display_amount',
        'payment_method',
        'date',
    )
    search_fields = ('title', 'user__username')
    list_filter = ('transaction_type', 'payment_method', 'date')

    @admin.display(description='Amount', ordering='amount')
    def display_amount(self, obj):
        return obj.formatted_amount()


@admin.register(Budget)
class BudgetAdmin(admin.ModelAdmin):
    list_display = ('user', 'display_category', 'display_amount', 'month', 'year')
    search_fields = ('user__username',)
    list_filter = ('month', 'year')

    @admin.display(description='Category', ordering='category')
    def display_category(self, obj):
        if obj.category_id:
            return obj.category
        return 'Overall Monthly'

    @admin.display(description='Amount', ordering='amount')
    def display_amount(self, obj):
        return obj.formatted_amount()
