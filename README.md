# Rupio – Personal Finance Manager

**Tagline:** *Every Rupee, Under Control.*

Rupio is a Django-based personal finance application that helps users track income, manage expenses, organize financial transactions, set monthly budgets, and understand their spending habits through reports and analytics in Indian Rupees (₹).

---

## Technology Stack

- **Backend:** Python 3, Django 6.1.4
- **Database:** SQLite (`db.sqlite3`)
- **Frontend:** HTML5, CSS3, Bootstrap 5, Bootstrap Icons, JavaScript
- **Charts:** Chart.js

---

## Project Structure

```text
rupio/
├── db.sqlite3
├── manage.py
├── requirements.txt
├── README.md
├── rupio/
│   ├── __init__.py
│   ├── asgi.py
│   ├── settings.py
│   ├── urls.py
│   └── wsgi.py
├── media/
│   └── logo/
│       ├── b.png
│       └── w.png
├── static/
│   ├── css/
│   │   └── style.css
│   ├── images/
│   │   ├── favicon.ico
│   │   ├── rupio-icon.png
│   │   └── rupio-logo.png
│   └── js/
│       └── script.js
├── templates/
│   ├── base.html
│   ├── registration/
│   │   ├── login.html
│   │   └── register.html
│   └── tracker/
│       ├── budget.html
│       ├── budget_form.html
│       ├── category_delete.html
│       ├── category_form.html
│       ├── category_list.html
│       ├── change_password.html
│       ├── dashboard.html
│       ├── profile.html
│       ├── reports.html
│       ├── transaction_delete.html
│       ├── transaction_form.html
│       └── transaction_list.html
└── tracker/
    ├── admin.py
    ├── apps.py
    ├── forms.py
    ├── migrations/
    │   ├── 0001_initial.py
    │   └── __init__.py
    ├── models.py
    ├── tests.py
    ├── urls.py
    └── views.py
```

---

## Installation Instructions

1. **Create a virtual environment:**
   ```bash
   python -m venv venv
   ```

2. **Activate the virtual environment (Windows):**
   ```bash
   venv\Scripts\activate
   ```

3. **Install required packages:**
   ```bash
   python -m pip install -r requirements.txt
   ```

4. **Apply database migrations:**
   ```bash
   python manage.py makemigrations
   python manage.py migrate
   ```

5. **Create an admin superuser (optional, for Django Admin):**
   ```bash
   python manage.py createsuperuser
   ```

6. **Run the development server:**
   ```bash
   python manage.py runserver
   ```

7. Open `http://127.0.0.1:8000/` in your browser.

---

## Main Modules

- **User Authentication:** Registration with automatic creation of default Income and Expense categories, login with show/hide password toggle, and POST-based logout.
- **Dashboard:** Displays Total Income, Total Expenses, Available Balance, Current Month Expenses, Monthly Budget Overview, Monthly Income vs Expense bar chart, Expense by Category doughnut chart, and the latest 5 transactions.
- **Income and Expense Management:** Full transaction CRUD (Add, List, Edit, Delete with POST confirmation), title search, filtering by transaction type, category, and date range, pagination (10 per page), and strict ownership/category-type validation.
- **Category Management:** Separate Income and Expense sections, search and type filters, custom category creation/editing, duplicate prevention, and delete protection when linked to transactions.
- **Budget Management:** Overall monthly budgets and category-wise expense budgets for any month/year, live remaining and exceeded calculations, color-coded progress bars (Normal `< 75%`, Near Limit `75%–100%`, Exceeded `> 100%`), and budget alerts.
- **Financial Reports:** Daily, monthly, yearly, and category-wise summaries with multi-filter support and three Chart.js visualizations (Income vs Expense bar chart, Category-wise Expense doughnut chart, and Monthly Spending Trend line chart).
- **CSV Export:** Downloads filtered or full user transactions to `rupio_transactions.csv` with UTF-8 BOM encoding for clean spreadsheet rendering.
- **User Profile:** View and update first name, last name, and email address, plus secure password changing (`PasswordChangeForm` with session retention).

---

## Database Models

- **`User`** *(Django built-in)*: Stores user credentials, name, and email.
- **`Category`**: Stores user-owned `name`, `category_type` (`income` / `expense`), and `created_at` with a unique constraint per user, name, and type.
- **`Transaction`**: Stores `user`, `category`, `title`, `amount` (`DecimalField`), `transaction_type`, `date`, `payment_method`, `description`, and `created_at` with positive-amount validation and category ownership/type matching.
- **`Budget`**: Stores `user`, optional `category` (`NULL` for overall monthly budgets), `amount`, `month` (1–12), `year`, and `created_at`, using partial unique constraints to prevent duplicate overall and category budgets per month/year.

---

## Important Functions in `tracker/views.py`

- `dashboard_view()` – Aggregates summary totals, current month's budget overview, Chart.js datasets, and recent transactions for the logged-in user.
- `register_view()` – Registers new users and calls `create_default_categories()` once upon registration.
- `login_view()` / `logout_view()` – Authenticates users and handles POST-only logout.
- `profile_view()` / `change_password_view()` – Updates user profile details and password while preserving the active login session.
- `transaction_list()`, `add_transaction()`, `edit_transaction()`, `delete_transaction()` – Handles transaction CRUD, search, filtering, and pagination.
- `category_list()`, `add_category()`, `edit_category()`, `delete_category()` – Manages user categories with duplicate and linked-transaction protection.
- `budget_view()`, `set_budget()` – Displays monthly/category budgets with actual spending metrics and creates or updates budgets without duplicates.
- `reports_view()` – Computes daily, monthly, yearly, and category-wise analytics and Chart.js datasets.
- `export_transactions_csv()` – Exports the logged-in user's filtered transactions to `rupio_transactions.csv`.

---

## Running Tests

Run Django's system check and automated test suite:

```bash
python manage.py check
python manage.py test
```

### Manual Testing Checklist

1. Register a new account at `/register/` and verify 13 default categories (8 Expense, 5 Income) appear under **Categories**.
2. Add Income and Expense transactions under **Transactions** and confirm **Dashboard** cards and charts update automatically.
3. Set an overall monthly budget and a category budget under **Budget**, then add expenses to verify progress bars and exceeded warnings.
4. Open **Reports**, test date/type/category/month/year filters, and click **Export CSV** to download `rupio_transactions.csv`.
5. Log in with a second user account and verify complete data isolation across Dashboard, Transactions, Categories, Budgets, Reports, and CSV export.

---

## Administration Panel

The separate administration workspace is available at `/control/`. Sign in at `/control/login/` with a Django staff account or superuser. Staff accounts can inspect the overview, users, and transactions; superuser access is required for account changes, platform default categories, audit logs, and settings.

Create an administrator locally with `python manage.py createsuperuser`. On deployment, apply migrations with `python manage.py migrate`.

Platform default categories are maintained separately from personal categories. Active defaults are copied when a new account is created. Changes to the platform catalog do not modify existing user categories or transaction records.

For production, set `DJANGO_DEBUG=false`, `DJANGO_SECRET_KEY`, and a comma-separated `DJANGO_ALLOWED_HOSTS`. HTTPS redirect and secure session cookies are enabled when debug is disabled. Set `DJANGO_SECURE_SSL_REDIRECT=false` only when HTTPS is terminated or handled elsewhere in a way that makes Django's request security detection reliable.

### Password reset email

The three-step password recovery flow is available at `/forgot-password/`. Email uses Gmail SMTP by default (`smtp.gmail.com`, port `587`, TLS). Configure `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, and optionally `DEFAULT_FROM_EMAIL` as environment variables; credentials are never stored in source. Tests use Django's in-memory email backend. The OTP expires after five minutes; reset requests are rate limited per client IP and resend is limited to once per minute.
