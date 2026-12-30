(() => {
  const flow = document.querySelector('[data-reset-flow]');
  if (!flow) return;

  const csrf = flow.querySelector('input[name="csrfmiddlewaretoken"]')?.value || document.querySelector('[name="csrfmiddlewaretoken"]')?.value || '';
  const showError = (form, message = '') => {
    const target = form.querySelector('[data-reset-error]');
    if (target) target.textContent = message;
  };
  let navigationPending = false;
  const transitionResetPage = url => {
    if (navigationPending) return;
    navigationPending = true;
    const target = new URL(url, window.location.origin);
    const path = target.pathname.replace(/\/$/, '') + '/';
    const templateId = path === '/forgot-password/' ? 'resetEmailSkeletonTemplate'
      : path === '/verify-otp/' ? 'resetOtpSkeletonTemplate'
        : path === '/reset-password/' ? 'resetPasswordSkeletonTemplate'
          : path === '/login/' ? 'authLoginSkeletonTemplate' : null;
    const template = templateId && document.getElementById(templateId);
    if (template && flow.isConnected) flow.replaceWith(template.content.firstElementChild.cloneNode(true));
    window.location.assign(target.href);
  };
  flow.querySelectorAll('a.reset-back').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    transitionResetPage(link.href);
  }));
  const request = async (url, payload) => {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf, 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      const error = new Error(data.message || 'Something went wrong. Please try again.');
      error.status = response.status;
      throw error;
    }
    return data;
  };
  const bindLoading = (form, callback) => form?.addEventListener('submit', async event => {
    event.preventDefault();
    showError(form);
    if (form.dataset.busy === '1') return;
    const button = form.querySelector('button[type="submit"]');
    const label = button?.innerHTML;
    form.dataset.busy = '1';
    if (button) { button.disabled = true; button.innerHTML = 'Please wait…'; }
    try { await callback(); }
    catch (error) { showError(form, error.message || 'Network error. Please try again.'); }
    finally {
      form.dataset.busy = '0';
      if (button) { button.disabled = false; button.innerHTML = label; }
    }
  });

  const emailForm = flow.querySelector('[data-reset-form="email"]');
  bindLoading(emailForm, async () => {
    const email = emailForm.elements.email.value.trim();
    if (!email) throw new Error('Enter your email address.');
    if (!emailForm.elements.email.validity.valid) throw new Error('Enter a valid email address.');
    let data;
    try {
      data = await request('/forgot-password/', { email });
    } catch (error) {
      if (error.status === 404 && window.showRupioToast) {
        window.showRupioToast(error.message, { level: 'error', title: 'Email not registered' });
        return;
      }
      throw error;
    }
    transitionResetPage(data.redirect_url);
  });

  const otpForm = flow.querySelector('[data-reset-form="otp"]');
  if (otpForm) {
    const boxes = [...otpForm.querySelectorAll('.reset-otp input')];
    boxes.forEach((box, index) => {
      box.addEventListener('input', () => {
        box.value = box.value.replace(/\D/g, '').slice(-1);
        showError(otpForm);
        if (box.value && index < boxes.length - 1) boxes[index + 1].focus();
      });
      box.addEventListener('keydown', event => {
        if (event.key === 'Backspace' && !box.value && index > 0) boxes[index - 1].focus();
        if (event.key === 'ArrowLeft' && index > 0) boxes[index - 1].focus();
        if (event.key === 'ArrowRight' && index < boxes.length - 1) boxes[index + 1].focus();
      });
      box.addEventListener('paste', event => {
        const pasted = (event.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
        if (!pasted) return;
        event.preventDefault();
        pasted.split('').forEach((digit, digitIndex) => { if (boxes[digitIndex]) boxes[digitIndex].value = digit; });
        boxes[Math.min(pasted.length, boxes.length - 1)].focus();
      });
    });
    bindLoading(otpForm, async () => {
      const code = boxes.map(box => box.value).join('');
      if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit verification code.');
      try {
        const data = await request('/verify-otp/', { code });
        transitionResetPage(data.redirect_url);
      } catch (error) {
        boxes.forEach(box => { box.value = ''; });
        boxes[0].focus();
        throw error;
      }
    });
    const resend = otpForm.querySelector('[data-resend]');
    const countdown = otpForm.querySelector('[data-countdown]');
    let seconds = Number(flow.dataset.resendIn || 0);
    const updateCountdown = () => {
      if (!countdown || !resend) return;
      countdown.textContent = `00:${String(Math.max(0, seconds)).padStart(2, '0')}`;
      resend.disabled = seconds > 0;
      if (seconds > 0) seconds -= 1;
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    resend?.addEventListener('click', async () => {
      if (resend.disabled) return;
      resend.disabled = true;
      try {
        const data = await request('/verify-otp/', { action: 'resend' });
        showError(otpForm);
        seconds = Number(data.resend_in || 60);
        updateCountdown();
      } catch (error) { showError(otpForm, error.message); seconds = 4; updateCountdown(); }
    });
    window.addEventListener('pagehide', () => window.clearInterval(timer), { once: true });
  }

  const passwordForm = flow.querySelector('[data-reset-form="password"]');
  if (passwordForm) {
    const password = passwordForm.elements.password;
    const meter = passwordForm.querySelector('[data-strength]');
    const label = passwordForm.querySelector('[data-strength-label]');
    password.addEventListener('input', () => {
      const value = password.value;
      let score = 0;
      if (value.length >= 8) score++;
      if (value.length >= 12) score++;
      if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
      if (/\d|[^A-Za-z0-9]/.test(value)) score++;
      meter.dataset.level = value ? String(Math.max(1, score)) : '0';
      label.textContent = !value ? '' : score <= 1 ? 'Weak' : score <= 2 ? 'Medium' : 'Strong';
      showError(passwordForm);
    });
    passwordForm.querySelectorAll('[data-password-toggle]').forEach(toggle => toggle.addEventListener('click', () => {
      const input = document.getElementById(toggle.dataset.passwordToggle);
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
      toggle.querySelector('i').className = visible ? 'bi bi-eye-slash' : 'bi bi-eye';
    }));
    bindLoading(passwordForm, async () => {
      const first = passwordForm.elements.password.value;
      const second = passwordForm.elements.confirm_password.value;
      if (!first || !second) throw new Error('Enter and confirm your new password.');
      if (first !== second) throw new Error('The passwords do not match.');
      const data = await request('/reset-password/', { password: first, confirm_password: second });
      transitionResetPage(data.redirect_url);
    });
  }
})();
