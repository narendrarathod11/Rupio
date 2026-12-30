import json
import logging
import secrets
import string
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model, password_validation
from django.core.cache import cache
from django.core.mail import send_mail
from django.core.exceptions import ValidationError
from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.crypto import salted_hmac, constant_time_compare
from django.views.decorators.http import require_http_methods

from .models import PasswordResetRequest

User = get_user_model()
logger = logging.getLogger(__name__)
OTP_TTL = timedelta(minutes=5)
TOKEN_TTL = timedelta(minutes=10)
RESEND_WAIT = 60
MAX_ATTEMPTS = 5


def _digest(value, salt):
    return salted_hmac(salt, value, secret=settings.SECRET_KEY).hexdigest()


def _flow(request):
    request_id = request.session.get('password_reset_request_id')
    if not request_id or not request.session.session_key:
        return None
    try:
        flow = PasswordResetRequest.objects.get(pk=request_id)
    except PasswordResetRequest.DoesNotExist:
        return None
    if not constant_time_compare(flow.session_key_hash, _digest(request.session.session_key, 'reset-session')):
        return None
    return flow


def _json_error(message, status=400):
    return JsonResponse({'ok': False, 'message': message}, status=status)


def _request_data(request):
    try:
        if request.content_type == 'application/json':
            return json.loads(request.body or '{}')
    except (ValueError, UnicodeDecodeError):
        return {}
    return request.POST


def _mask(email):
    local, _, domain = email.partition('@')
    return f'{local[:1]}***@{domain}' if domain else email


def _issue_code(flow):
    code = ''.join(secrets.choice(string.digits) for _ in range(6))
    flow.otp_hash = _digest(code, f'password-reset-otp-{flow.pk}')
    flow.expires_at = timezone.now() + OTP_TTL
    flow.is_verified = False
    flow.verified_at = None
    flow.attempts = 0
    flow.reset_token_hash = ''
    flow.token_expires_at = None
    flow.save(update_fields=['otp_hash', 'expires_at', 'is_verified', 'verified_at', 'attempts', 'reset_token_hash', 'token_expires_at'])
    if flow.user_id:
        first_name = flow.user.first_name.strip() or flow.user.username
        send_mail(
            'RUPIO – Password Reset Verification Code',
            f'Hello {first_name},\n\nYour RUPIO password reset code is {code}. It expires in five minutes.\n\nNever share this code with anyone. If you did not request a password reset, you can ignore this email.',
            getattr(settings, 'DEFAULT_FROM_EMAIL', 'RUPIO <no-reply@rupio.local>'),
            [flow.email],
            fail_silently=False,
        )


@require_http_methods(['GET', 'POST'])
def forgot_password_view(request):
    if request.method == 'GET':
        return render(request, 'registration/password_reset_form.html')
    data = _request_data(request)
    email = str(data.get('email', '')).strip().lower()
    from django.core.validators import validate_email
    try:
        validate_email(email)
    except ValidationError:
        return _json_error('Enter a valid email address.')

    now = timezone.now()
    ip = request.META.get('REMOTE_ADDR', 'unknown')
    # Bound requests per client and address while keeping the response identical for unknown accounts.
    if cache.get(f'password-reset-ip:{ip}', 0) >= 10 or cache.get(f'password-reset-ip-cooldown:{ip}'):
        return _json_error('Please wait a little before requesting another code.', 429)

    users = list(User.objects.filter(email__iexact=email, is_active=True).order_by('pk')[:2])
    if len(users) != 1:
        return _json_error('No account is registered with this email. Check the address or create an account.', 404)

    if not request.session.session_key:
        request.session.create()
    user = users[0]
    flow = PasswordResetRequest.objects.create(
        user=user, email=email, expires_at=now + OTP_TTL,
        session_key_hash=_digest(request.session.session_key, 'reset-session'),
    )
    request.session['password_reset_request_id'] = flow.pk
    request.session.pop('password_reset_token', None)
    try:
        _issue_code(flow)
    except Exception:
        # Keep the same response for known and unknown addresses. Delivery failures
        # should be diagnosed from server logs, never exposed as account existence.
        logger.exception('Password reset email delivery failed')
    cache.set(f'password-reset-ip:{ip}', cache.get(f'password-reset-ip:{ip}', 0) + 1, 3600)
    cache.set(f'password-reset-ip-cooldown:{ip}', True, RESEND_WAIT)
    return JsonResponse({'ok': True, 'message': 'If an account matches that email, a verification code has been sent.', 'redirect_url': '/verify-otp/', 'masked_email': _mask(email), 'resend_in': RESEND_WAIT})


@require_http_methods(['GET', 'POST'])
def verify_otp_view(request):
    flow = _flow(request)
    if request.method == 'GET':
        if not flow:
            return redirect('password_reset')
        sent_at = flow.expires_at - OTP_TTL
        return render(request, 'registration/password_reset_verify.html', {'masked_email': _mask(flow.email), 'resend_in': max(0, RESEND_WAIT - int((timezone.now() - sent_at).total_seconds()))})
    if not flow:
        return _json_error('Your reset session has expired. Request a new code.', 403)
    action = str(_request_data(request).get('action', 'verify'))
    now = timezone.now()
    if action == 'resend':
        seconds_left = RESEND_WAIT - int((now - (flow.expires_at - OTP_TTL)).total_seconds())
        if seconds_left > 0:
            return _json_error(f'Please wait {seconds_left} seconds before requesting another code.', 429)
        if flow.resend_count >= 5:
            return _json_error('You have requested too many codes. Start again later.', 429)
        flow.resend_count += 1
        flow.created_at = now
        flow.save(update_fields=['resend_count', 'created_at'])
        try:
            _issue_code(flow)
        except Exception:
            logger.exception('Password reset email delivery failed')
        return JsonResponse({'ok': True, 'message': 'If an account matches that email, a new code has been sent.', 'resend_in': RESEND_WAIT})
    code = str(_request_data(request).get('code', '')).strip()
    if len(code) != 6 or not code.isdigit():
        return _json_error('Enter the six-digit verification code.')
    if not flow.user_id or flow.expires_at <= now or flow.attempts >= MAX_ATTEMPTS or not constant_time_compare(flow.otp_hash, _digest(code, f'password-reset-otp-{flow.pk}')):
        flow.attempts += 1
        if flow.attempts >= MAX_ATTEMPTS:
            flow.otp_hash = ''
        flow.save(update_fields=['attempts', 'otp_hash'])
        return _json_error('That code is invalid or expired. Request a new code and try again.')
    token = secrets.token_urlsafe(32)
    flow.is_verified = True
    flow.verified_at = now
    flow.otp_hash = ''
    flow.reset_token_hash = _digest(token, f'password-reset-token-{flow.pk}')
    flow.token_expires_at = now + TOKEN_TTL
    flow.save(update_fields=['is_verified', 'verified_at', 'otp_hash', 'reset_token_hash', 'token_expires_at'])
    request.session['password_reset_token'] = token
    return JsonResponse({'ok': True, 'message': 'Code verified.', 'redirect_url': '/reset-password/'})


@require_http_methods(['GET', 'POST'])
def reset_password_view(request):
    flow = _flow(request)
    token = request.session.get('password_reset_token', '')
    valid = bool(flow and flow.user_id and flow.is_verified and flow.used_at is None and flow.token_expires_at and flow.token_expires_at > timezone.now() and token and constant_time_compare(flow.reset_token_hash, _digest(token, f'password-reset-token-{flow.pk}')))
    if request.method == 'GET':
        return render(request, 'registration/password_reset_confirm.html', {'valid_reset': valid}) if valid else redirect('password_reset')
    if not valid:
        return _json_error('Your reset session has expired. Request a new code.', 403)
    data = _request_data(request)
    password = str(data.get('password', ''))
    confirm = str(data.get('confirm_password', ''))
    if password != confirm:
        return _json_error('The passwords do not match.')
    try:
        password_validation.validate_password(password, flow.user)
    except ValidationError as error:
        return _json_error(' '.join(error.messages))
    flow.user.set_password(password)
    flow.user.save(update_fields=['password'])
    flow.used_at = timezone.now()
    flow.reset_token_hash = ''
    flow.is_verified = False
    flow.save(update_fields=['used_at', 'reset_token_hash', 'is_verified'])
    PasswordResetRequest.objects.filter(user=flow.user, used_at__isnull=True).exclude(pk=flow.pk).delete()
    request.session.pop('password_reset_request_id', None)
    request.session.pop('password_reset_token', None)
    return JsonResponse({'ok': True, 'message': 'Password reset successfully. You can now sign in with your new password.', 'redirect_url': '/login/?password-reset=success'})
