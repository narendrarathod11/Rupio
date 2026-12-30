from functools import wraps

from django.contrib.auth.views import redirect_to_login
from django.core.exceptions import PermissionDenied


def admin_required(superuser=False):
    def decorator(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            user = request.user
            if not user.is_authenticated:
                return redirect_to_login(request.get_full_path(), '/control/login/')
            if not (user.is_staff or user.is_superuser):
                raise PermissionDenied
            if superuser and not user.is_superuser:
                raise PermissionDenied
            return view(request, *args, **kwargs)
        return wrapped
    return decorator
