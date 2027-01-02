window.addEventListener('pageshow', function (event) {
    if (event.persisted && document.getElementById('mainContent')) {
        window.location.reload();
    }
});

document.addEventListener('DOMContentLoaded', function () {
    const CHART_JS_CDN = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js';
    let chartJsLoadPromise = null;
    const dropdownRegistry = [];
    const tooltipElement = document.createElement('div');
    tooltipElement.className = 'rupio-tooltip';
    tooltipElement.id = 'rupioCustomTooltip';
    tooltipElement.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltipElement);
    let activeTooltipTarget = null;
    let tooltipShowTimer = null;
    let tooltipHideTimer = null;

    function tooltipTargetFor(node) {
        return node && node.nodeType === Node.ELEMENT_NODE
            ? node.closest('[title], [data-bs-title], [data-rupio-tooltip]')
            : null;
    }

    function prepareTooltipTarget(target) {
        if (!target) return '';
        const title = target.getAttribute('title') || target.getAttribute('data-bs-title');
        if (title) {
            target.setAttribute('data-rupio-tooltip', title);
        }
        target.removeAttribute('title');
        target.removeAttribute('data-bs-title');
        if (target.getAttribute('data-bs-toggle') === 'tooltip') {
            target.removeAttribute('data-bs-toggle');
        }
        return target.getAttribute('data-rupio-tooltip') || '';
    }

    function syncTooltipDescription(target, add) {
        if (!target) return;
        const describedBy = (target.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        const tooltipId = tooltipElement.id;
        const next = add
            ? Array.from(new Set(describedBy.concat(tooltipId)))
            : describedBy.filter(function (id) { return id !== tooltipId; });
        if (next.length) target.setAttribute('aria-describedby', next.join(' '));
        else target.removeAttribute('aria-describedby');
    }

    function hideRupioTooltip() {
        window.clearTimeout(tooltipShowTimer);
        window.clearTimeout(tooltipHideTimer);
        if (activeTooltipTarget) syncTooltipDescription(activeTooltipTarget, false);
        activeTooltipTarget = null;
        tooltipElement.classList.remove('is-visible');
    }

    function showRupioTooltip(target, delay) {
        const text = prepareTooltipTarget(target);
        const calculatorTrigger = target.closest('[data-calculator-toggle]');
        if (calculatorTrigger && calculatorTrigger.getAttribute('aria-expanded') === 'true') {
            hideRupioTooltip();
            return;
        }
        if (!text || (target.closest('.sidebar-nav .nav-link, #profileDockTrigger') && !document.body.classList.contains('sidebar-collapsed'))) {
            return;
        }
        window.clearTimeout(tooltipShowTimer);
        window.clearTimeout(tooltipHideTimer);
        if (activeTooltipTarget && activeTooltipTarget !== target) syncTooltipDescription(activeTooltipTarget, false);
        activeTooltipTarget = target;
        tooltipElement.textContent = text;
        const isSidebarTooltip = Boolean(target.closest('.sidebar-nav .nav-link, #profileDockTrigger, #sidebarBrandLink'))
            && document.body.classList.contains('sidebar-collapsed');
        tooltipElement.classList.toggle('is-sidebar-tooltip', isSidebarTooltip);

        function positionTooltip() {
            if (!target.isConnected || !activeTooltipTarget) return;
            const rect = target.getBoundingClientRect();
            const tipRect = tooltipElement.getBoundingClientRect();
            const gap = 8;
            if (isSidebarTooltip) {
                const sideLeft = rect.right + gap;
                const left = sideLeft + tipRect.width <= window.innerWidth - 8
                    ? sideLeft
                    : Math.max(8, rect.left - tipRect.width - gap);
                const top = Math.max(8, Math.min(
                    window.innerHeight - tipRect.height - 8,
                    rect.top + (rect.height - tipRect.height) / 2
                ));
                tooltipElement.style.left = left + 'px';
                tooltipElement.style.top = top + 'px';
                return;
            }
            const top = rect.top >= tipRect.height + gap + 8
                ? rect.top - tipRect.height - gap
                : Math.min(window.innerHeight - tipRect.height - 8, rect.bottom + gap);
            const left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, rect.left + (rect.width - tipRect.width) / 2));
            tooltipElement.style.left = left + 'px';
            tooltipElement.style.top = Math.max(8, top) + 'px';
        }

        const revealTooltip = function () {
            if (activeTooltipTarget !== target) return;
            positionTooltip();
            syncTooltipDescription(target, true);
            tooltipElement.classList.add('is-visible');
        };
        if (isSidebarTooltip) {
            revealTooltip();
        } else {
            tooltipShowTimer = window.setTimeout(revealTooltip, delay ? 280 : 0);
        }
    }

    function prepareTooltips(root) {
        const container = root || document;
        if (container.nodeType === Node.ELEMENT_NODE && container.matches('[title], [data-bs-title]')) {
            prepareTooltipTarget(container);
        }
        if (container.querySelectorAll) {
            container.querySelectorAll('[title], [data-bs-title]').forEach(prepareTooltipTarget);
        }
    }

    prepareTooltips(document);
    const tooltipObserver = new MutationObserver(function (mutations) {
        mutations.forEach(function (mutation) {
            if (mutation.type === 'attributes') {
                prepareTooltipTarget(mutation.target);
            } else {
                mutation.addedNodes.forEach(function (node) {
                    if (node.nodeType === Node.ELEMENT_NODE) prepareTooltips(node);
                });
            }
        });
    });
    tooltipObserver.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['title', 'data-bs-title'],
    });

    document.addEventListener('pointerover', function (event) {
        const target = tooltipTargetFor(event.target);
        if (target && (!target.contains(event.relatedTarget))) showRupioTooltip(target, true);
    });
    document.addEventListener('pointerout', function (event) {
        if (activeTooltipTarget && (event.target === activeTooltipTarget || activeTooltipTarget.contains(event.target)) && !activeTooltipTarget.contains(event.relatedTarget)) {
            tooltipHideTimer = window.setTimeout(hideRupioTooltip, 40);
        }
    });
    document.addEventListener('focusin', function (event) {
        const target = tooltipTargetFor(event.target);
        if (target) showRupioTooltip(target, false);
    });
    document.addEventListener('focusout', function (event) {
        if (activeTooltipTarget && (event.target === activeTooltipTarget || activeTooltipTarget.contains(event.target))) {
            window.setTimeout(function () {
                if (!activeTooltipTarget || !activeTooltipTarget.contains(document.activeElement)) hideRupioTooltip();
            }, 0);
        }
    });
    window.addEventListener('scroll', hideRupioTooltip, { capture: true, passive: true });
    window.addEventListener('resize', hideRupioTooltip, { passive: true });

    function dropdownMotionDelay() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 190;
    }

    function pruneDropdownRegistry() {
        for (let index = dropdownRegistry.length - 1; index >= 0; index -= 1) {
            const record = dropdownRegistry[index];
            if (!record.panel.isConnected) {
                if (record.isOpen()) {
                    record.setOpen(false, false);
                }
                dropdownRegistry.splice(index, 1);
            }
        }
    }

    function registerDropdown(panel, trigger, isOpen, setOpen) {
        if (!panel || !trigger) {
            return;
        }
        pruneDropdownRegistry();
        const existing = dropdownRegistry.find(function (item) { return item.panel === panel; });
        if (existing) {
            if (!existing.triggers.includes(trigger)) {
                existing.triggers.push(trigger);
            }
            return;
        }
        dropdownRegistry.push({ panel: panel, trigger: trigger, triggers: [trigger], isOpen: isOpen, setOpen: setOpen });
    }

    function dropdownRecordIsActive(record) {
        return record.isOpen() || Boolean(record.panel.__rupioClosing);
    }

    function toggleRegisteredDropdown(record) {
        if (record.isOpen()) {
            record.setOpen(false, false);
            return;
        }

        const conflicts = dropdownRegistry.filter(function (item) {
            if (item === record || !dropdownRecordIsActive(item)) {
                return false;
            }
            // A nested popover, such as currency choices inside the profile menu,
            // may remain open with its containing popover.
            return !item.panel.contains(record.panel);
        });
        if (!conflicts.length) {
            record.setOpen(true, false);
            return;
        }

        conflicts.forEach(function (item) { item.setOpen(false, false); });
        // Start the new popover immediately while the previous one fades out.
        record.setOpen(true, false);
    }

    document.addEventListener('click', function (event) {
        const record = dropdownRegistry.find(function (item) {
            return item.triggers.some(function (trigger) { return trigger.contains(event.target); });
        });
        if (record) {
            event.preventDefault();
            event.stopImmediatePropagation();
            toggleRegisteredDropdown(record);
        }
    }, true);

    document.addEventListener('click', function (event) {
        dropdownRegistry.forEach(function (item) {
            if (item.isOpen() && !item.panel.contains(event.target) && !item.triggers.some(function (trigger) { return trigger.contains(event.target); })) {
                item.setOpen(false, false);
            }
        });
    });

    document.addEventListener('click', function (event) {
        if (event.target.closest('.sidebar-nav .nav-link')) {
            closeRegisteredDropdowns();
        }
    }, true);

    // Listen in capture phase so scrolls inside nested containers are handled too.
    // Closing instead of repositioning keeps portaled menus attached to their trigger.
    window.addEventListener('scroll', function (event) {
        const scrollTarget = event.target;
        const scrollIsInsideOpenPanel = Boolean(scrollTarget && scrollTarget.nodeType) && dropdownRegistry.some(function (item) {
            return item.isOpen() && item.panel.contains(scrollTarget);
        });
        if (scrollIsInsideOpenPanel) {
            return;
        }
        closeRegisteredDropdowns();
    }, { capture: true, passive: true });

    document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') {
            return;
        }
        const openRecords = dropdownRegistry.filter(function (item) { return item.isOpen(); });
        const record = openRecords[openRecords.length - 1];
        if (record) {
            event.preventDefault();
            event.stopPropagation();
            record.setOpen(false, true);
        }
    }, true);

    function deferDropdownCleanup(panel, cleanup) {
        window.clearTimeout(panel.__rupioCloseTimer);
        panel.__rupioClosing = true;
        panel.__rupioCloseTimer = window.setTimeout(function () {
            if (!panel.classList.contains('is-open')) {
                cleanup();
                panel.__rupioClosing = false;
            }
        }, dropdownMotionDelay());
    }

    function closeRegisteredDropdowns() {
        pruneDropdownRegistry();
        dropdownRegistry.forEach(function (item) {
            if (item.isOpen()) {
                item.setOpen(false, false);
            }
        });
    }

    function initToastNotifications(root) {
        const container = root || document;
        const region = container.matches && container.matches('#rupioToastRegion')
            ? container
            : container.querySelector('#rupioToastRegion');
        if (!region) {
            return;
        }

        const seen = new Set();
        region.querySelectorAll('[data-toast]').forEach(function (toast) {
            const key = toast.className + '|' + (toast.querySelector('.rupio-toast-message') || {}).textContent;
            if (seen.has(key)) {
                toast.remove();
                return;
            }
            seen.add(key);
            if (toast.dataset.toastInitialized === '1') {
                return;
            }
            toast.dataset.toastInitialized = '1';

            const duration = Math.max(1000, Number(toast.dataset.timeout) || 4500);
            const progress = toast.querySelector('.rupio-toast-progress');
            let remaining = duration;
            let startedAt = 0;
            let dismissTimer = null;
            let isPaused = false;
            let isLeaving = false;

            function dismiss() {
                if (isLeaving) {
                    return;
                }
                isLeaving = true;
                window.clearTimeout(dismissTimer);
                toast.classList.remove('is-visible', 'is-paused');
                toast.classList.add('is-leaving');
                window.setTimeout(function () {
                    toast.remove();
                    if (!region.querySelector('[data-toast]')) {
                        region.remove();
                    }
                }, window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300);
            }

            function pause() {
                if (isPaused || isLeaving) {
                    return;
                }
                isPaused = true;
                remaining = Math.max(0, remaining - (performance.now() - startedAt));
                window.clearTimeout(dismissTimer);
                toast.classList.add('is-paused');
                if (progress) {
                    progress.style.transition = 'none';
                    progress.style.transform = 'scaleX(' + (remaining / duration) + ')';
                }
            }

            function resume() {
                if (!isPaused || isLeaving) {
                    return;
                }
                isPaused = false;
                toast.classList.remove('is-paused');
                if (remaining <= 0) {
                    dismiss();
                    return;
                }
                startedAt = performance.now();
                dismissTimer = window.setTimeout(dismiss, remaining);
                if (progress) {
                    progress.style.transition = 'none';
                    progress.style.transform = 'scaleX(' + (remaining / duration) + ')';
                    void progress.offsetWidth;
                    progress.style.transition = 'transform ' + remaining + 'ms linear';
                    progress.style.transform = 'scaleX(0)';
                }
            }

            toast.addEventListener('mouseenter', pause);
            toast.addEventListener('mouseleave', resume);
            toast.addEventListener('focusin', pause);
            toast.addEventListener('focusout', function (event) {
                if (!toast.contains(event.relatedTarget)) {
                    resume();
                }
            });
            const closeButton = toast.querySelector('[data-toast-close]');
            if (closeButton) {
                closeButton.addEventListener('click', dismiss);
            }

            window.requestAnimationFrame(function () {
                if (isLeaving) {
                    return;
                }
                toast.classList.add('is-visible');
                startedAt = performance.now();
                dismissTimer = window.setTimeout(dismiss, remaining);
                if (progress) {
                    progress.style.transition = 'transform ' + remaining + 'ms linear';
                    progress.style.transform = 'scaleX(0)';
                }
            });
        });
    }

    window.showRupioToast = function (message, options) {
        const settings = options || {};
        const level = settings.level === 'success' ? 'success' : settings.level === 'warning' ? 'warning' : 'error';
        let region = document.getElementById('rupioToastRegion');
        if (!region) {
            region = document.createElement('div');
            region.className = 'rupio-toast-region';
            region.id = 'rupioToastRegion';
            region.setAttribute('aria-label', 'Notifications');
            region.setAttribute('aria-live', 'polite');
            region.setAttribute('aria-relevant', 'additions');
            document.body.appendChild(region);
        }

        const toast = document.createElement('article');
        toast.className = 'rupio-toast rupio-toast--' + level;
        toast.dataset.toast = '';
        toast.dataset.timeout = String(settings.timeout || 6000);
        toast.setAttribute('role', level === 'error' ? 'alert' : 'status');
        toast.setAttribute('aria-atomic', 'true');

        const icon = document.createElement('div');
        icon.className = 'rupio-toast-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = level === 'success' ? '✓' : level === 'warning' ? '!' : '×';
        icon.style.fontSize = '1.3rem';
        icon.style.fontWeight = '600';

        const copy = document.createElement('div');
        copy.className = 'rupio-toast-copy';
        const title = document.createElement('strong');
        title.className = 'rupio-toast-title';
        title.textContent = settings.title || (level === 'error' ? 'Account not found' : level === 'success' ? 'Success' : 'Please note');
        const body = document.createElement('p');
        body.className = 'rupio-toast-message';
        body.textContent = String(message || '');
        copy.append(title, body);

        const close = document.createElement('button');
        close.className = 'rupio-toast-close';
        close.type = 'button';
        close.dataset.toastClose = '';
        close.setAttribute('aria-label', 'Dismiss notification');
        close.textContent = '×';
        close.style.fontSize = '1.2rem';

        toast.append(icon, copy, close);
        region.appendChild(toast);
        initToastNotifications(region);
    };

    function adoptToastNotifications(sourceDocument) {
        const sourceRegion = sourceDocument.getElementById('rupioToastRegion');
        if (!sourceRegion) {
            return;
        }
        let currentRegion = document.getElementById('rupioToastRegion');
        if (!currentRegion) {
            currentRegion = document.createElement('div');
            currentRegion.className = 'rupio-toast-region';
            currentRegion.id = 'rupioToastRegion';
            currentRegion.setAttribute('aria-label', 'Notifications');
            currentRegion.setAttribute('aria-live', 'polite');
            currentRegion.setAttribute('aria-relevant', 'additions');
            document.body.appendChild(currentRegion);
        }
        const existing = new Set(Array.from(currentRegion.querySelectorAll('[data-toast]')).map(function (toast) {
            return toast.className + '|' + (toast.querySelector('.rupio-toast-message') || {}).textContent;
        }));
        sourceRegion.querySelectorAll('[data-toast]').forEach(function (toast) {
            const key = toast.className + '|' + (toast.querySelector('.rupio-toast-message') || {}).textContent;
            if (!existing.has(key)) {
                currentRegion.appendChild(document.importNode(toast, true));
                existing.add(key);
            }
        });
        initToastNotifications(currentRegion);
    }

    function ensureChartJsLoaded() {
        if (typeof Chart !== 'undefined') {
            return Promise.resolve();
        }
        if (chartJsLoadPromise) {
            return chartJsLoadPromise;
        }
        chartJsLoadPromise = new Promise(function (resolve, reject) {
            const script = document.createElement('script');
            script.src = CHART_JS_CDN;
            script.async = true;
            script.onload = function () {
                if (typeof Chart === 'undefined') {
                    chartJsLoadPromise = null;
                    script.remove();
                    reject(new Error('Chart.js did not initialize'));
                    return;
                }
                resolve();
            };
            script.onerror = function () {
                chartJsLoadPromise = null;
                script.remove();
                reject(new Error('Failed to load Chart.js'));
            };
            document.head.appendChild(script);
        });
        return chartJsLoadPromise;
    }

    function initPasswordToggles(root) {
        const container = root || document;
        const toggleButtons = container.querySelectorAll('.btn-toggle-password');
        toggleButtons.forEach(function (button) {
            if (button.dataset.boundPasswordToggle === '1') {
                return;
            }
            button.dataset.boundPasswordToggle = '1';
            button.addEventListener('click', function () {
                const targetId = button.getAttribute('data-target');
                const passwordInput = document.getElementById(targetId);
                const icon = button.querySelector('i');

                if (!passwordInput) {
                    return;
                }

                if (passwordInput.type === 'password') {
                    passwordInput.type = 'text';
                    if (icon) {
                        icon.classList.remove('bi-eye');
                        icon.classList.add('bi-eye-slash');
                    }
                    button.setAttribute('aria-label', 'Hide password');
                } else {
                    passwordInput.type = 'password';
                    if (icon) {
                        icon.classList.remove('bi-eye-slash');
                        icon.classList.add('bi-eye');
                    }
                    button.setAttribute('aria-label', 'Show password');
                }
            });
        });
    }

    function initAuthInteractions(root) {
        const container = root || document;
        container.querySelectorAll('.auth-split-fields').forEach(function (form) {
            if (form.dataset.boundAuthMotion === '1') return;
            form.dataset.boundAuthMotion = '1';
            form.addEventListener('submit', function () {
                if (form.checkValidity()) form.classList.add('is-submitting');
            });
        });

        container.querySelectorAll('.auth-password-meter').forEach(function (meter) {
            const field = meter.closest('.auth-split-field');
            const input = field && field.querySelector('input[type="password"], input[type="text"]');
            if (!input || input.dataset.boundAuthStrength === '1') return;
            input.dataset.boundAuthStrength = '1';
            input.addEventListener('input', function () {
                const value = input.value || '';
                const score = [
                    value.length >= 8,
                    /[a-z]/.test(value) && /[A-Z]/.test(value),
                    /\d/.test(value),
                    /[^A-Za-z0-9]/.test(value),
                ].filter(Boolean).length;
                meter.querySelectorAll('span').forEach(function (segment, index) {
                    segment.classList.toggle('is-active', index < score);
                });
            });
        });
    }

    function initAuthNavigation(root) {
        const container = root || document;
        const authPage = container.matches && container.matches('.auth-page')
            ? container
            : container.querySelector('.auth-page');
        if (!authPage || authPage.dataset.boundAuthNavigation === '1') return;
        authPage.dataset.boundAuthNavigation = '1';

        let navigating = false;
        const cachedPageRequests = new Map();
        const cachedPageStates = new Map();

        function loadAuthPage(target) {
            const key = target.pathname;
            if (!cachedPageRequests.has(key)) {
                cachedPageStates.set(key, 'pending');
                const request = window.fetch(target.href, {
                    credentials: 'same-origin',
                    headers: { 'X-Requested-With': 'Rupio-Auth-Navigation' },
                }).then(function (response) {
                    if (!response.ok) throw new Error('Could not load account page');
                    return response.text();
                }).then(function (html) {
                    cachedPageStates.set(key, 'ready');
                    return html;
                }).catch(function (error) {
                    cachedPageRequests.delete(key);
                    cachedPageStates.delete(key);
                    throw error;
                });
                cachedPageRequests.set(key, request);
            }
            return cachedPageRequests.get(key);
        }

        const switcher = authPage.querySelector('.auth-page-switch');
        if (switcher) {
            switcher.querySelectorAll('a[href]').forEach(function (link) {
                const warmPage = function () {
                    loadAuthPage(new URL(link.href, window.location.href)).catch(function () {});
                };
                link.addEventListener('pointerenter', warmPage, { once: true });
                link.addEventListener('focus', warmPage, { once: true });
            });

            const nextPageLink = switcher.querySelector('a:not(.is-active)[href]');
            if (nextPageLink) {
                window.setTimeout(function () {
                    loadAuthPage(new URL(nextPageLink.href, window.location.href)).catch(function () {});
                }, 0);
            }
        }

        async function showAuthPage(url, addHistory, force) {
            if (navigating) return;
            const target = new URL(url, window.location.href);
            if (target.origin !== window.location.origin) return;
            if (!force && target.pathname === window.location.pathname && target.search === window.location.search) return;
            navigating = true;

            authPage.dataset.authActive = target.pathname.replace(/\/$/, '').endsWith('/register') ? 'register' : 'login';
            if (switcher) {
                switcher.classList.remove('is-switching');
                switcher.classList.add('is-switching');
                window.setTimeout(function () { switcher.classList.remove('is-switching'); }, 360);
                switcher.querySelectorAll('a').forEach(function (link) {
                    const active = new URL(link.href, window.location.href).pathname === target.pathname;
                    link.classList.toggle('is-active', active);
                    if (active) link.setAttribute('aria-current', 'page');
                    else link.removeAttribute('aria-current');
                });
            }
            if (addHistory) window.history.pushState({ authPage: true }, '', target.href);

            try {
                const currentCard = authPage.querySelector('.auth-split-card');
                let currentContent = currentCard && currentCard.querySelector('.auth-split-form-content');
                const targetIsRegister = target.pathname.replace(/\/$/, '').endsWith('/register');
                const authSkeleton = document.getElementById(targetIsRegister ? 'authRegisterSkeletonTemplate' : 'authLoginSkeletonTemplate');
                const pageRequest = loadAuthPage(target);
                if (currentContent && authSkeleton && cachedPageStates.get(target.pathname) === 'pending') {
                    const skeletonContent = authSkeleton.content.firstElementChild.cloneNode(true);
                    currentContent.replaceWith(skeletonContent);
                    currentContent = skeletonContent;
                }
                const html = await pageRequest;
                const parsed = new DOMParser().parseFromString(html, 'text/html');
                const nextCard = parsed.querySelector('.auth-page .auth-split-card');
                const nextContent = nextCard && nextCard.querySelector('.auth-split-form-content');
                currentContent = currentCard && currentCard.querySelector('.auth-split-form-content');
                if (!nextCard || !currentCard || !nextContent || !currentContent) {
                    throw new Error('Account page markup was not found');
                }

                currentCard.classList.remove('auth-split-card--login', 'auth-split-card--register');
                currentCard.classList.add(
                    nextCard.classList.contains('auth-split-card--register')
                        ? 'auth-split-card--register'
                        : 'auth-split-card--login'
                );
                currentCard.setAttribute('aria-label', nextCard.getAttribute('aria-label') || 'Account access');
                nextContent.classList.add('is-auth-content-entering');
                currentContent.replaceWith(nextContent);
                if (parsed.title) document.title = parsed.title;
                initPageFeatures(nextContent);
                window.requestAnimationFrame(function () {
                    nextContent.classList.remove('is-auth-content-entering');
                });
            } catch (error) {
                window.location.assign(target.href);
            } finally {
                navigating = false;
            }
        }

        authPage.addEventListener('click', function (event) {
            const link = event.target.closest('a[href]');
            if (!link || !authPage.contains(link) || event.defaultPrevented || event.button !== 0
                || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target) return;
            const target = new URL(link.href, window.location.href);
            if (target.origin !== window.location.origin || !/^\/(login|register)\/?$/.test(target.pathname)) return;
            event.preventDefault();
            showAuthPage(target.href, true);
        });

        window.addEventListener('popstate', function () {
            if (document.querySelector('.auth-page')) showAuthPage(window.location.href, false, true);
        });
    }

    function initTransactionCategoryFilter(root) {
        const container = root || document;
        const categoryTypesElement = container.querySelector('#category-types-map');
        const typeSelect = container.querySelector('#id_transaction_type');
        const categorySelect = container.querySelector('#id_category');

        if (!categoryTypesElement || !typeSelect || !categorySelect || typeSelect.dataset.boundCategoryFilter === '1') {
            return;
        }
        typeSelect.dataset.boundCategoryFilter = '1';

        const categoryTypes = JSON.parse(categoryTypesElement.textContent);

        function filterCategoriesByType() {
            const selectedType = typeSelect.value;
            const currentCategory = categorySelect.value;

            Array.from(categorySelect.options).forEach(function (option) {
                if (!option.value) {
                    option.hidden = false;
                    option.disabled = false;
                    return;
                }

                const optionType = categoryTypes[option.value];
                const matches = !selectedType || optionType === selectedType;
                option.hidden = !matches;
                option.disabled = !matches;
            });

            if (currentCategory && selectedType && categoryTypes[currentCategory] !== selectedType) {
                categorySelect.value = '';
            }
        }

        filterCategoriesByType();
        typeSelect.addEventListener('change', filterCategoriesByType);
    }

    function destroyExistingChart(canvas) {
        if (typeof Chart !== 'undefined' && typeof Chart.getChart === 'function') {
            const existing = Chart.getChart(canvas);
            if (existing) {
                existing.destroy();
            }
        }
    }

    function initCharts(root) {
        const container = root || document;
        const spendingDataElement = container.querySelector('#spending-activity-data');
        const spendingCanvas = container.querySelector('#spendingActivityChart');
        const monthlyDataElement = container.querySelector('#monthly-chart-data');
        const monthlyCanvas = container.querySelector('#monthlyIncomeExpenseChart');
        const categoryDataElement = container.querySelector('#category-chart-data');
        const categoryCanvas = container.querySelector('#categoryExpenseChart');
        const trendDataElement = container.querySelector('#trend-chart-data');
        const trendCanvas = container.querySelector('#spendingTrendChart');
        const dashboardChartShell = spendingCanvas ? spendingCanvas.closest('[data-dashboard-chart]') : null;
        const chartShells = Array.from(container.querySelectorAll('[data-rupio-chart]'));
        chartShells.forEach(function (shell) {
            shell.classList.remove('is-chart-ready', 'has-chart-error');
            shell.setAttribute('aria-busy', 'true');
            const chartError = shell.querySelector('[data-rupio-chart-error]');
            if (chartError) chartError.hidden = true;
        });

        const needsChart = (spendingDataElement && spendingCanvas) ||
            (monthlyDataElement && monthlyCanvas) ||
            (categoryDataElement && categoryCanvas) ||
            (trendDataElement && trendCanvas);

        if (!needsChart) {
            return;
        }

        ensureChartJsLoaded().then(function () {
            if (typeof Chart === 'undefined') {
                throw new Error('Chart.js is unavailable');
            }

            if (spendingDataElement && spendingCanvas && document.body.contains(spendingCanvas)) {
                destroyExistingChart(spendingCanvas);
                const spendingData = JSON.parse(spendingDataElement.textContent);
                const expenses = spendingData.expenses || [];
                const maxVal = Math.max.apply(null, expenses.concat([0]));
                const trackCeiling = maxVal > 0 ? maxVal * 1.18 : 1000;

                const roundedTrackPlugin = {
                    id: 'rupioSpendingTracks',
                    beforeDatasetsDraw: function (chart) {
                        const meta = chart.getDatasetMeta(0);
                        if (!meta || !meta.data || !meta.data.length) {
                            return;
                        }
                        const ctx = chart.ctx;
                        const yScale = chart.scales.y;
                        const topY = yScale.top;
                        const bottomY = yScale.bottom;
                        const height = Math.max(0, bottomY - topY);

                        ctx.save();
                        ctx.fillStyle = (chart.options.plugins.rupioSpendingTracks && chart.options.plugins.rupioSpendingTracks.trackColor) || '#E5E7EB';
                        meta.data.forEach(function (bar) {
                            const barWidth = bar.width || 16;
                            const x = bar.x - barWidth / 2;
                            const radius = Math.min(8, barWidth / 2);
                            if (typeof ctx.roundRect === 'function') {
                                ctx.beginPath();
                                ctx.roundRect(x, topY, barWidth, height, radius);
                                ctx.fill();
                            } else {
                                ctx.fillRect(x, topY, barWidth, height);
                            }
                        });
                        ctx.restore();
                    },
                };

                new Chart(spendingCanvas, {
                    type: 'bar',
                    data: {
                        labels: spendingData.labels,
                        datasets: [
                            {
                                label: 'Expenses (INR)',
                                data: expenses,
                                backgroundColor: '#6F767E',
                                hoverBackgroundColor: '#1A1D1F',
                                borderRadius: 8,
                                borderSkipped: false,
                                barPercentage: 0.56,
                                categoryPercentage: 0.72,
                            },
                        ],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                backgroundColor: '#1A1D1F',
                                padding: 12,
                                cornerRadius: 12,
                                displayColors: false,
                                titleFont: { family: 'Inter, sans-serif', size: 13, weight: '600' },
                                bodyFont: { family: 'Inter, sans-serif', size: 13, weight: '500' },
                                filter: function (context) {
                                    return Number(context.raw || 0) > 0;
                                },
                                callbacks: {
                                    title: function (items) {
                                        const fullMonths = [
                                            'January', 'February', 'March', 'April', 'May', 'June',
                                            'July', 'August', 'September', 'October', 'November', 'December',
                                        ];
                                        return items.length ? (fullMonths[items[0].dataIndex] || items[0].label) : '';
                                    },
                                    label: function (context) {
                                        const value = Number(context.raw || 0);
                                        return 'Expenses: ' + String.fromCharCode(0x20B9) + value.toLocaleString('en-IN', {
                                            minimumFractionDigits: 0,
                                            maximumFractionDigits: 2,
                                        });
                                    },
                                },
                            },
                        },
                        scales: {
                            x: {
                                grid: { display: false },
                                border: { display: false },
                                ticks: {
                                    color: '#9A9FA5',
                                    font: {
                                        family: 'Inter, sans-serif',
                                        size: 12,
                                    },
                                },
                            },
                            y: {
                                beginAtZero: true,
                                suggestedMax: trackCeiling,
                                border: { display: false },
                                grid: {
                                    color: '#F2F2F4',
                                },
                                ticks: {
                                    display: false,
                                    maxTicksLimit: 5,
                                },
                            },
                        },
                    },
                    plugins: [roundedTrackPlugin],
                });
                if (dashboardChartShell) {
                    dashboardChartShell.classList.add('is-chart-ready');
                    dashboardChartShell.setAttribute('aria-busy', 'false');
                }
            }

            if (monthlyDataElement && monthlyCanvas && document.body.contains(monthlyCanvas)) {
                destroyExistingChart(monthlyCanvas);
                const monthlyData = JSON.parse(monthlyDataElement.textContent);
                new Chart(monthlyCanvas, {
                    type: 'bar',
                    data: {
                        labels: monthlyData.labels,
                        datasets: [
                            {
                                label: 'Income (₹)',
                                data: monthlyData.income,
                                backgroundColor: '#C7CBD0',
                                borderRadius: 6,
                                borderSkipped: false,
                            },
                            {
                                label: 'Expense (₹)',
                                data: monthlyData.expense,
                                backgroundColor: '#1A1D1F',
                                borderRadius: 6,
                                borderSkipped: false,
                            },
                        ],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                callbacks: {
                                    label: function (context) {
                                        const value = Number(context.raw || 0);
                                        return context.dataset.label + ': ₹' + value.toLocaleString('en-IN', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                        });
                                    },
                                },
                            },
                        },
                        animation: { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 850, easing: 'easeOutQuart' },
                        scales: {
                            x: {
                                grid: { display: false },
                                border: { display: false },
                                ticks: { color: '#6F767E', font: { family: 'Inter, sans-serif', size: 11 } },
                            },
                            y: {
                                beginAtZero: true,
                                border: { display: false },
                                grid: { color: '#ECEDEF' },
                                ticks: {
                                    color: '#6F767E',
                                    font: { family: 'Inter, sans-serif', size: 10 },
                                    callback: function (value) {
                                        return '₹' + Number(value).toLocaleString('en-IN');
                                    },
                                },
                            },
                        },
                    },
                });
                const chartShell = monthlyCanvas.closest('[data-rupio-chart]');
                if (chartShell) {
                    chartShell.classList.add('is-chart-ready');
                    chartShell.setAttribute('aria-busy', 'false');
                }
            }

            if (categoryDataElement && categoryCanvas && document.body.contains(categoryCanvas)) {
                destroyExistingChart(categoryCanvas);
                const categoryData = JSON.parse(categoryDataElement.textContent);
                const chartColors = ['#1A1D1F', '#4D5661', '#858D97', '#B8BDC4', '#68717B', '#D2D5DA', '#969DA5', '#3C434B'];
                container.querySelectorAll('.reports-legend-dot').forEach(function (dot) {
                    dot.style.backgroundColor = chartColors[Number(dot.dataset.index || 0) % chartColors.length];
                });

                new Chart(categoryCanvas, {
                    type: 'doughnut',
                    data: {
                        labels: categoryData.labels,
                        datasets: [
                            {
                                data: categoryData.amounts,
                                backgroundColor: categoryData.labels.map(function (_, index) {
                                    return chartColors[index % chartColors.length];
                                }),
                                borderWidth: 2,
                                borderColor: '#FFFFFF',
                            },
                        ],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '62%',
                        animation: { animateRotate: true, animateScale: true, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900, easing: 'easeOutQuart' },
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                callbacks: {
                                    label: function (context) {
                                        const value = Number(context.raw || 0);
                                        const datasetValues = context.dataset.data || [];
                                        const total = datasetValues.reduce(function (sum, item) {
                                            return sum + Number(item || 0);
                                        }, 0);
                                        const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : '0.0';
                                        return context.label + ': ₹' + value.toLocaleString('en-IN', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                        }) + ' (' + percentage + '%)';
                                    },
                                },
                            },
                        },
                    },
                });
                const chartShell = categoryCanvas.closest('[data-rupio-chart]');
                if (chartShell) {
                    chartShell.classList.add('is-chart-ready');
                    chartShell.setAttribute('aria-busy', 'false');
                }
            }

            if (trendDataElement && trendCanvas && document.body.contains(trendCanvas)) {
                destroyExistingChart(trendCanvas);
                const trendData = JSON.parse(trendDataElement.textContent);
                const trendContext = trendCanvas.getContext('2d');
                const trendFill = trendContext.createLinearGradient(0, 0, 0, trendCanvas.clientHeight || 260);
                trendFill.addColorStop(0, 'rgba(26, 29, 31, 0.16)');
                trendFill.addColorStop(1, 'rgba(26, 29, 31, 0.005)');
                new Chart(trendCanvas, {
                    type: 'line',
                    data: {
                        labels: trendData.labels,
                        datasets: [
                            {
                                label: 'Monthly Expenses (₹)',
                                data: trendData.expense,
                                borderColor: '#1A1D1F',
                                backgroundColor: trendFill,
                                fill: true,
                                tension: 0.38,
                                pointBackgroundColor: '#1A1D1F',
                                pointRadius: 0,
                                pointHoverRadius: 4,
                            },
                        ],
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                callbacks: {
                                    label: function (context) {
                                        const value = Number(context.raw || 0);
                                        return context.dataset.label + ': ₹' + value.toLocaleString('en-IN', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                        });
                                    },
                                },
                            },
                        },
                        animation: { duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 950, easing: 'easeOutQuart' },
                        scales: {
                            x: {
                                grid: { display: false },
                                border: { display: false },
                                ticks: { color: '#6F767E', font: { family: 'Inter, sans-serif', size: 11 } },
                            },
                            y: {
                                beginAtZero: true,
                                border: { display: false },
                                grid: { color: '#ECEDEF' },
                                ticks: {
                                    color: '#6F767E',
                                    font: { family: 'Inter, sans-serif', size: 10 },
                                    callback: function (value) {
                                        return '₹' + Number(value).toLocaleString('en-IN');
                                    },
                                },
                            },
                        },
                    },
                });
                const chartShell = trendCanvas.closest('[data-rupio-chart]');
                if (chartShell) {
                    chartShell.classList.add('is-chart-ready');
                    chartShell.setAttribute('aria-busy', 'false');
                }
            }
        }).catch(function () {
            chartShells.forEach(function (shell) {
                if (shell.classList.contains('is-chart-ready')) return;
                shell.classList.add('has-chart-error');
                shell.setAttribute('aria-busy', 'false');
                const errorPanel = shell.querySelector('[data-rupio-chart-error]');
                const retryButton = shell.querySelector('[data-rupio-chart-retry]');
                if (errorPanel) errorPanel.hidden = false;
                if (retryButton && retryButton.dataset.chartRetryBound !== '1') {
                    retryButton.dataset.chartRetryBound = '1';
                    retryButton.addEventListener('click', function () { initCharts(container); });
                }
            });
        });
    }

    function initProgressBars(root) {
        const container = root || document;
        const fills = container.querySelectorAll('.dash-progress-fill[data-progress]');
        if (!fills.length) {
            return;
        }
        window.requestAnimationFrame(function () {
            fills.forEach(function (el) {
                const target = Number(el.getAttribute('data-progress') || 0);
                const clamped = Math.max(0, Math.min(100, target));
                el.style.width = clamped + '%';
            });
        });
    }

    function initTransactionsAddMenu(root) {
        const container = root || document;
        const addControl = container.querySelector('#transactionsAddControl');
        if (!addControl || addControl.dataset.boundAddMenu === '1') {
            return;
        }
        addControl.dataset.boundAddMenu = '1';
        const trigger = addControl.querySelector('#transactionsAddTrigger');
        const menu = addControl.querySelector('#transactionsAddMenu');
        if (!trigger || !menu) {
            return;
        }

        function positionMenu() {
            const triggerRect = trigger.getBoundingClientRect();
            menu.style.position = 'fixed';
            menu.style.top = (triggerRect.bottom + 8) + 'px';
            menu.style.left = (triggerRect.right - 175) + 'px';
            menu.style.right = 'auto';
            menu.style.zIndex = '1080';
        }

        function setOpen(isOpen, restoreFocus) {
            if (isOpen) {
                window.clearTimeout(menu.__rupioCloseTimer);
                menu.__rupioClosing = false;
                document.body.appendChild(menu);
                positionMenu();
                void menu.offsetWidth;
                window.addEventListener('resize', positionMenu);
            } else {
                window.removeEventListener('resize', positionMenu);
            }
            addControl.classList.toggle('is-open', isOpen);
            menu.classList.toggle('is-open', isOpen);
            trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            menu.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
            menu.toggleAttribute('inert', !isOpen);
            if (!isOpen) {
                deferDropdownCleanup(menu, function () {
                    if (trigger.isConnected) {
                        trigger.insertAdjacentElement('afterend', menu);
                    } else {
                        menu.remove();
                    }
                    menu.style.position = '';
                    menu.style.top = '';
                    menu.style.left = '';
                    menu.style.right = '';
                    menu.style.zIndex = '';
                });
            }
            if (!isOpen && restoreFocus) {
                trigger.focus();
            }
        }
        menu.__rupioSetOpen = setOpen;
        registerDropdown(menu, trigger, function () { return addControl.classList.contains('is-open'); }, setOpen);
    }

    function initTransactionsDateRange(root) {
        const container = root || document;
        const picker = container.querySelector('#transactionsDatePicker');
        if (!picker || picker.dataset.boundDateRange === '1') {
            return;
        }
        picker.dataset.boundDateRange = '1';
        const singleDateMode = picker.dataset.calendarMode === 'single';
        const toggle = picker.querySelector('#transactionsDateRangeToggle');
        const panel = picker.querySelector('#transactionsDateRangePanel');
        const startInput = picker.querySelector('#start_date') || picker.querySelector('#id_date');
        const endInput = singleDateMode ? null : picker.querySelector('#end_date');
        const display = picker.querySelector('#transactionsDateRangeValue');
        const clearButton = picker.querySelector('#transactionsDateClear');
        const calendarDays = picker.querySelector('#transactionsCalendarDays');
        const calendarMonth = picker.querySelector('#transactionsCalendarMonth');
        const calendarHint = picker.querySelector('#transactionsCalendarHint');
        if (!toggle || !panel || !startInput || (!singleDateMode && !endInput) || !display || !clearButton || !calendarDays || !calendarMonth || !calendarHint) {
            return;
        }

        const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
        let visibleMonth;
        const initialDate = parseDateValue(startInput.value || (endInput && endInput.value)) || new Date();
        visibleMonth = new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);

        function setOpen(isOpen, restoreFocus) {
            if (isOpen) {
                window.clearTimeout(panel.__rupioCloseTimer);
                panel.__rupioClosing = false;
                // Keep the calendar outside the scrolling filter sheet or transaction form.
                document.body.appendChild(panel);
                positionPanel();
                window.addEventListener('resize', positionPanel);
                window.visualViewport?.addEventListener('resize', positionPanel);
                window.visualViewport?.addEventListener('scroll', positionPanel);
            } else {
                window.removeEventListener('resize', positionPanel);
                window.visualViewport?.removeEventListener('resize', positionPanel);
                window.visualViewport?.removeEventListener('scroll', positionPanel);
            }
            picker.classList.toggle('is-open', isOpen);
            panel.classList.toggle('is-open', isOpen);
            toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
            panel.toggleAttribute('inert', !isOpen);
            if (!isOpen) {
                deferDropdownCleanup(panel, function () {
                    if (picker.isConnected) {
                        picker.appendChild(panel);
                    } else {
                        panel.remove();
                    }
                    panel.style.top = '';
                    panel.style.left = '';
                    panel.style.width = '';
                    panel.style.maxHeight = '';
                });
            }
            if (!isOpen && restoreFocus) {
                toggle.focus();
            }
        }

        function positionPanel() {
            const pickerRect = picker.getBoundingClientRect();
            const viewport = window.visualViewport;
            const width = viewport?.width ?? document.documentElement.clientWidth;
            const height = viewport?.height ?? window.innerHeight;
            const left = viewport?.offsetLeft ?? 0;
            const top = viewport?.offsetTop ?? 0;
            const mobile = window.matchMedia('(max-width: 767.98px)').matches;
            const panelWidth = Math.min(mobile ? 312 : 250, Math.max(0, width - 24));
            const preferredLeft = mobile ? left + (width - panelWidth) / 2 : pickerRect.right - panelWidth;
            panel.style.left = Math.max(left + 12, Math.min(preferredLeft, left + width - panelWidth - 12)) + 'px';
            panel.style.width = panelWidth + 'px';
            panel.style.maxHeight = Math.max(0, height - 16) + 'px';

            const panelHeight = panel.offsetHeight;
            const spaceBelow = top + height - pickerRect.bottom - 16;
            const spaceAbove = pickerRect.top - top - 16;
            const placeAbove = spaceBelow < panelHeight && spaceAbove > spaceBelow;
            const preferredTop = placeAbove ? pickerRect.top - panelHeight - 8 : pickerRect.bottom + 8;
            panel.style.top = Math.max(top + 8, Math.min(preferredTop, top + height - panelHeight - 8)) + 'px';
        }
        panel.__rupioSetOpen = setOpen;
        registerDropdown(panel, toggle, function () { return picker.classList.contains('is-open'); }, setOpen);

        function formatDate(value, includeYear) {
            if (!value) {
                return '';
            }
            const parts = value.split('-').map(Number);
            const date = new Date(parts[0], parts[1] - 1, parts[2]);
            return new Intl.DateTimeFormat('en-GB', includeYear
                ? { day: '2-digit', month: 'short', year: 'numeric' }
                : { day: '2-digit', month: 'short' }).format(date);
        }

        function parseDateValue(value) {
            if (!value) {
                return null;
            }
            const parts = value.split('-').map(Number);
            return new Date(parts[0], parts[1] - 1, parts[2]);
        }

        function toDateValue(date) {
            return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
        }

        function renderCalendar() {
            calendarMonth.textContent = monthLabel.format(visibleMonth);
            calendarDays.replaceChildren();
            const year = visibleMonth.getFullYear();
            const month = visibleMonth.getMonth();
            const firstWeekday = new Date(year, month, 1).getDay();
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const start = startInput.value;
            const end = endInput ? endInput.value : '';

            for (let blank = 0; blank < firstWeekday; blank += 1) {
                const spacer = document.createElement('span');
                spacer.className = 'transactions-calendar-spacer';
                spacer.setAttribute('aria-hidden', 'true');
                calendarDays.appendChild(spacer);
            }

            for (let day = 1; day <= daysInMonth; day += 1) {
                const date = new Date(year, month, day);
                const value = toDateValue(date);
                const isStart = value === start;
                const isEnd = !singleDateMode && value === end;
                const isInRange = Boolean(start && end && value > start && value < end);
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'transactions-calendar-day';
                button.textContent = String(day);
                button.dataset.date = value;
                button.setAttribute('role', 'gridcell');
                button.setAttribute('aria-label', new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(date));
                if (isStart || isEnd) {
                    button.classList.add('is-range-edge');
                    button.setAttribute('aria-pressed', 'true');
                } else {
                    button.setAttribute('aria-pressed', 'false');
                }
                if (isInRange) {
                    button.classList.add('is-in-range');
                }
                const today = new Date();
                if (year === today.getFullYear() && month === today.getMonth() && day === today.getDate()) {
                    button.classList.add('is-today');
                }
                calendarDays.appendChild(button);
            }

            calendarHint.textContent = singleDateMode ? 'Select a date' : (start && !end ? 'Select end date' : 'Select start date');
            if (panel.classList.contains('is-open')) positionPanel();
        }

        function updateDateRangeLabel() {
            const start = startInput.value;
            const end = endInput ? endInput.value : '';
            if (singleDateMode) {
                display.textContent = start ? formatDate(start, true) : 'Select date';
                clearButton.hidden = !start;
                toggle.setAttribute('aria-label', start ? 'Choose date: ' + display.textContent : 'Choose a date');
                return;
            }
            if (!start && !end) {
                display.textContent = 'Select date range';
            } else if (start && end) {
                const startYear = start.slice(0, 4);
                const endYear = end.slice(0, 4);
                display.textContent = formatDate(start, startYear !== endYear) + ' – ' + formatDate(end, true);
            } else if (start) {
                display.textContent = formatDate(start, true) + ' – Select end date';
            } else {
                display.textContent = 'Select start date – ' + formatDate(end, true);
            }
            clearButton.hidden = !start && !end;
            toggle.setAttribute('aria-label', 'Choose date range: ' + display.textContent);
        }

        calendarDays.addEventListener('click', function (event) {
            const dayButton = event.target.closest('[data-date]');
            if (!dayButton) {
                return;
            }
            // Rendering the selected range replaces this button; don't interpret that as
            // an outside click after the document-level dropdown manager runs.
            event.stopPropagation();
            const value = dayButton.dataset.date;
            if (singleDateMode) {
                startInput.value = value;
                startInput.dispatchEvent(new Event('change', { bubbles: true }));
                updateDateRangeLabel();
                renderCalendar();
                setOpen(false, true);
                return;
            }
            let rangeCompleted = false;
            if (!startInput.value || endInput.value) {
                startInput.value = value;
                endInput.value = '';
            } else if (value < startInput.value) {
                startInput.value = value;
                endInput.value = '';
            } else {
                endInput.value = value;
                rangeCompleted = true;
            }
            updateDateRangeLabel();
            renderCalendar();
            if (rangeCompleted) {
                setOpen(false, true);
                startInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
            const selectedDay = calendarDays.querySelector('[data-date="' + value + '"]');
            if (!rangeCompleted && selectedDay) {
                selectedDay.focus();
            }
        });

        panel.querySelectorAll('[data-calendar-month]').forEach(function (button) {
            button.addEventListener('click', function () {
                const offset = button.dataset.calendarMonth === 'next' ? 1 : -1;
                visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + offset, 1);
                renderCalendar();
            });
        });

        function clearDates() {
            startInput.value = '';
            if (endInput) {
                endInput.value = '';
            }
            startInput.dispatchEvent(new Event('change', { bubbles: true }));
            visibleMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
            updateDateRangeLabel();
            renderCalendar();
        }

        clearButton.addEventListener('click', function (event) {
            event.stopPropagation();
            clearDates();
        });
        const panelClear = picker.querySelector('#transactionsCalendarClear');
        if (panelClear) {
            panelClear.addEventListener('click', clearDates);
        }
        renderCalendar();
        updateDateRangeLabel();

    }

    function initTransactionsFilterSelects(root) {
        const container = root || document;
        const selects = Array.from(container.querySelectorAll('[data-filter-select]'));
        if (!selects.length) {
            return;
        }

        selects.forEach(function (select) {
            if (select.dataset.boundFilterSelect === '1') {
                return;
            }
            select.dataset.boundFilterSelect = '1';
            const input = select.querySelector('input[type="hidden"]');
            const trigger = select.querySelector('.transactions-filter-select-trigger');
            const menu = select.querySelector('.transactions-filter-select-menu');
            const valueLabel = select.querySelector('.transactions-filter-select-value');
            const isTransactionTypeSelect = Boolean(
                input && (input.name === 'transaction_type' || select._linkedNativeSelect?.id === 'id_transaction_type')
            );
            if (!input || !trigger || !menu || !valueLabel || !menu.querySelector('.transactions-filter-select-option')) {
                return;
            }
            if (isTransactionTypeSelect) {
                decorateTransactionTypeOptions(menu);
                const selectedOption = menu.querySelector('.transactions-filter-select-option[aria-selected="true"]');
                const selectedType = input.value || (selectedOption && selectedOption.dataset.value) || '';
                if (selectedType === 'income' || selectedType === 'expense') {
                    setTransactionTypeLabel(valueLabel, selectedType, valueLabel.textContent.trim());
                }
            }

            function setOpen(isOpen, restoreFocus) {
                if (isOpen) {
                    window.clearTimeout(menu.__rupioCloseTimer);
                    menu.__rupioClosing = false;
                    document.body.appendChild(menu);
                    positionMenu();
                    void menu.offsetWidth;
                    window.addEventListener('resize', positionMenu);
                } else {
                    window.removeEventListener('resize', positionMenu);
                }
                select.classList.toggle('is-open', isOpen);
                menu.classList.toggle('is-open', isOpen);
                trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
                menu.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
                menu.toggleAttribute('inert', !isOpen);
                if (!isOpen) {
                    deferDropdownCleanup(menu, function () {
                        if (trigger.isConnected) {
                            trigger.insertAdjacentElement('afterend', menu);
                        } else {
                            menu.remove();
                        }
                        menu.style.position = '';
                        menu.style.top = '';
                        menu.style.bottom = '';
                        menu.style.left = '';
                        menu.style.right = '';
                        menu.style.width = '';
                        menu.style.maxHeight = '';
                        menu.style.overflowY = '';
                        menu.style.zIndex = '';
                    });
                }
                if (!isOpen && restoreFocus) {
                    trigger.focus();
                }
            }

            function positionMenu() {
                const selectRect = select.getBoundingClientRect();
                const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;
                const spaceBelow = viewportHeight - selectRect.bottom - 12;
                const spaceAbove = selectRect.top - 12;
                menu.style.position = 'fixed';
                menu.style.left = (selectRect.left - 1) + 'px';
                menu.style.right = 'auto';
                menu.style.width = (selectRect.width + 2) + 'px';
                menu.style.overflowY = 'auto';
                menu.style.zIndex = '1120';
                if (spaceBelow < 180 && spaceAbove > spaceBelow) {
                    menu.style.top = 'auto';
                    menu.style.bottom = (viewportHeight - selectRect.top + 7) + 'px';
                    menu.style.maxHeight = Math.max(120, Math.min(260, spaceAbove)) + 'px';
                } else {
                    menu.style.bottom = 'auto';
                    menu.style.top = (selectRect.bottom + 7) + 'px';
                    menu.style.maxHeight = Math.max(120, Math.min(260, spaceBelow)) + 'px';
                }
            }
            menu.__rupioSetOpen = setOpen;
            registerDropdown(menu, trigger, function () { return select.classList.contains('is-open'); }, setOpen);

            menu.addEventListener('click', function (event) {
                const option = event.target.closest('.transactions-filter-select-option');
                if (!option || option.disabled) {
                    return;
                }
                const currentOptions = Array.from(menu.querySelectorAll('.transactions-filter-select-option'));
                input.value = option.dataset.value || '';
                input.dispatchEvent(new Event('change', { bubbles: true }));
                if (isTransactionTypeSelect) {
                    setTransactionTypeLabel(valueLabel, input.value, option.dataset.labelText || option.textContent.trim());
                } else {
                    valueLabel.textContent = option.textContent.trim();
                }
                currentOptions.forEach(function (item) {
                    item.setAttribute('aria-selected', item === option ? 'true' : 'false');
                });
                if (select._linkedNativeSelect) {
                    select._linkedNativeSelect.value = input.value;
                    select._linkedNativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
                }
                setOpen(false, true);
            });
        });

    }

    function createTransactionTypeIcon(type) {
        if (type !== 'income' && type !== 'expense') {
            return null;
        }
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        svg.classList.add('transaction-type-option-icon', 'transaction-type-option-icon--' + type);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', type === 'income' ? 'M7 17 17 7M7 7h10v10' : 'M7 7 17 17M7 17h10V7');
        svg.appendChild(path);
        return svg;
    }

    function setTransactionTypeLabel(target, type, text) {
        target.replaceChildren();
        const icon = createTransactionTypeIcon(type);
        if (icon) {
            target.appendChild(icon);
        }
        const label = document.createElement('span');
        label.textContent = text;
        target.appendChild(label);
    }

    function decorateTransactionTypeOptions(menu) {
        menu.querySelectorAll('.transactions-filter-select-option').forEach(function (option) {
            const type = option.dataset.value;
            if (type !== 'income' && type !== 'expense') {
                return;
            }
            const text = option.dataset.labelText || option.textContent.trim();
            option.dataset.labelText = text;
            setTransactionTypeLabel(option, type, text);
        });
    }

    function initGlassFormSelects(root) {
        const container = root || document;
        const nativeSelects = Array.from(container.querySelectorAll('.glass-modal select.form-select'));
        if (!nativeSelects.length) {
            return;
        }

        nativeSelects.forEach(function (nativeSelect) {
            if (nativeSelect.dataset.boundGlassSelect === '1' || nativeSelect.closest('[data-no-glass-select]')) {
                return;
            }
            nativeSelect.dataset.boundGlassSelect = '1';
            nativeSelect.classList.add('glass-native-select');
            nativeSelect.setAttribute('tabindex', '-1');
            nativeSelect.setAttribute('aria-hidden', 'true');

            const wrapper = document.createElement('div');
            wrapper.className = 'transactions-filter-select glass-modal-select';
            const isTransactionTypeSelect = nativeSelect.id === 'id_transaction_type';
            if (isTransactionTypeSelect) {
                wrapper.classList.add('glass-modal-select--transaction-type');
            }
            wrapper.setAttribute('data-filter-select', 'true');

            const proxyInput = document.createElement('input');
            proxyInput.type = 'hidden';

            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'transactions-filter-select-trigger';
            trigger.setAttribute('aria-haspopup', 'listbox');
            trigger.setAttribute('aria-expanded', 'false');

            const valueLabel = document.createElement('span');
            valueLabel.className = 'transactions-filter-select-value';

            const caretSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            caretSvg.setAttribute('class', 'transactions-filter-select-caret');
            caretSvg.setAttribute('viewBox', '0 0 24 24');
            caretSvg.setAttribute('fill', 'none');
            caretSvg.setAttribute('stroke', 'currentColor');
            caretSvg.setAttribute('stroke-width', '1.8');
            caretSvg.setAttribute('aria-hidden', 'true');
            const caretPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            caretPath.setAttribute('d', 'm6 9 6 6 6-6');
            caretSvg.appendChild(caretPath);

            trigger.appendChild(valueLabel);
            trigger.appendChild(caretSvg);

            const menu = document.createElement('div');
            menu.className = 'transactions-filter-select-menu';
            menu.setAttribute('role', 'listbox');
            menu.setAttribute('aria-hidden', 'true');
            menu.setAttribute('inert', '');

            wrapper.appendChild(proxyInput);
            wrapper.appendChild(trigger);
            wrapper.appendChild(menu);
            wrapper._linkedNativeSelect = nativeSelect;

            nativeSelect.insertAdjacentElement('afterend', wrapper);

            function syncFromNative() {
                const visibleOptions = Array.from(nativeSelect.options).filter(function (opt) {
                    return !opt.hidden && !opt.disabled;
                });
                menu.innerHTML = '';
                let selectedOpt = visibleOptions.find(function (opt) {
                    return opt.value === nativeSelect.value;
                }) || visibleOptions[0] || nativeSelect.options[0];

                if (visibleOptions.length) {
                    visibleOptions.forEach(function (opt) {
                        const btn = document.createElement('button');
                        btn.type = 'button';
                        btn.className = 'transactions-filter-select-option';
                        btn.setAttribute('role', 'option');
                        btn.dataset.value = opt.value;
                        const optionText = opt.textContent.trim();
                        if (isTransactionTypeSelect && (opt.value === 'income' || opt.value === 'expense')) {
                            setTransactionTypeLabel(btn, opt.value, optionText);
                        } else {
                            btn.textContent = optionText;
                        }
                        btn.setAttribute('aria-selected', selectedOpt && opt.value === selectedOpt.value ? 'true' : 'false');
                        menu.appendChild(btn);
                    });
                } else {
                    const emptyBtn = document.createElement('button');
                    emptyBtn.type = 'button';
                    emptyBtn.className = 'transactions-filter-select-option';
                    emptyBtn.disabled = true;
                    emptyBtn.dataset.value = '';
                    emptyBtn.textContent = 'No options available';
                    menu.appendChild(emptyBtn);
                }

                proxyInput.value = selectedOpt ? selectedOpt.value : '';
                if (isTransactionTypeSelect && selectedOpt) {
                    setTransactionTypeLabel(valueLabel, selectedOpt.value, selectedOpt.textContent.trim());
                } else {
                    valueLabel.textContent = selectedOpt ? selectedOpt.textContent.trim() : 'Select option';
                }
            }

            syncFromNative();
            nativeSelect.addEventListener('change', syncFromNative);

            const parentForm = nativeSelect.closest('form');
            if (parentForm && nativeSelect.id === 'id_category') {
                const typeSelect = parentForm.querySelector('#id_transaction_type');
                if (typeSelect) {
                    typeSelect.addEventListener('change', syncFromNative);
                }
            }
        });
    }

    function initTransactionActionMenus(root) {
        const container = root || document;
        const menus = container.querySelectorAll('.transaction-actions');
        if (!menus.length) {
            return;
        }
        menus.forEach(function (menu) {
            if (menu.dataset.boundAnimatedActions === '1') {
                return;
            }
            menu.dataset.boundAnimatedActions = '1';
            const summary = menu.querySelector('summary');
            const actionPanel = menu.querySelector('.transaction-actions-menu');
            if (!summary || !actionPanel) {
                return;
            }
            function setOpen(isOpen, restoreFocus) {
                window.clearTimeout(menu.__rupioCloseTimer);
                if (isOpen) {
                    menu.__rupioClosing = false;
                    menu.removeAttribute('data-closing');
                    menu.open = true;
                } else if (menu.open) {
                    menu.__rupioClosing = true;
                    menu.setAttribute('data-closing', 'true');
                    menu.open = false;
                    menu.__rupioCloseTimer = window.setTimeout(function () {
                        menu.removeAttribute('data-closing');
                        menu.__rupioClosing = false;
                    }, dropdownMotionDelay());
                }
                summary.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
                actionPanel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
                actionPanel.toggleAttribute('inert', !isOpen);
                if (!isOpen && restoreFocus) {
                    summary.focus();
                }
            }
            menu.__rupioSetOpen = setOpen;
            registerDropdown(menu, summary, function () { return menu.open; }, setOpen);
        });
    }

    function initPageFeatures(root) {
        initAuthNavigation(root);
        initAuthInteractions(root);
        initNotificationBells(root);
        initPasswordToggles(root);
        initTransactionCategoryFilter(root);
        initGlassFormSelects(root);
        initTransactionsAddMenu(root);
        initTransactionsFilterSelects(root);
        initTransactionActionMenus(root);
        initTransactionsDateRange(root);
        initCharts(root);
        initProgressBars(root);
        initDashboardCalculator(root);
    }

    function initDashboardCalculator(root) {
        const scope = root || document;
        const calculators = [];
        if (scope.matches && scope.matches('[data-calculator]')) calculators.push(scope);
        if (scope.querySelectorAll) calculators.push.apply(calculators, scope.querySelectorAll('[data-calculator]'));
        calculators.forEach(function (calculator) {
            if (calculator.__rupioCalculatorReady) return;
            calculator.__rupioCalculatorReady = true;
            const toggle = calculator.querySelector('[data-calculator-toggle]');
            const panel = calculator.querySelector('[data-calculator-panel]');
            const expression = calculator.querySelector('[data-calculator-expression]');
            const value = calculator.querySelector('[data-calculator-value]');
            const historyPanel = calculator.querySelector('[data-calculator-history-view]');
            const historyList = calculator.querySelector('[data-calculator-history-list]');
            const mainView = calculator.querySelector('[data-calculator-main-view]');
            if (!toggle || !panel || !value) return;

            let current = '0';
            let stored = null;
            let operator = null;
            let replaceCurrent = false;
            let justEvaluated = false;
            const historyStorageKey = 'rupio_calculator_history_v1_' + (calculator.getAttribute('data-calculator-user') || 'guest');
            let history = [];
            try {
                const savedHistory = JSON.parse(window.localStorage.getItem(historyStorageKey) || '[]');
                if (Array.isArray(savedHistory)) {
                    history = savedHistory.filter(function (item) {
                        return item && typeof item.expression === 'string' && typeof item.result === 'string' && item.result !== 'Error' && Number.isFinite(Number(item.result));
                    }).slice(0, 5);
                }
            } catch (error) { history = []; }

            function displayNumber(number) {
                if (!Number.isFinite(number)) return 'Error';
                const rounded = Number.parseFloat(number.toPrecision(11));
                return String(rounded);
            }
            function render() {
                value.textContent = current;
                value.classList.remove('is-updating');
                void value.offsetWidth;
                value.classList.add('is-updating');
                if (expression) expression.textContent = stored !== null && operator ? displayNumber(stored) + ' ' + ({ '+': '+', '-': '−', '*': '×', '/': '÷' }[operator]) : '';
            }
            function renderHistory() {
                if (!historyPanel || !historyList) return;
                historyList.replaceChildren();
                if (!history.length) {
                    const empty = document.createElement('li');
                    empty.className = 'dash-calculator-history-empty';
                    empty.textContent = 'Your recent calculations will appear here.';
                    historyList.appendChild(empty);
                    return;
                }
                history.forEach(function (item) {
                    const row = document.createElement('li');
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'dash-calculator-history-item';
                    button.setAttribute('data-calculator-history-result', item.result);
                    const details = document.createElement('span');
                    details.className = 'dash-calculator-history-details';
                    const equation = document.createElement('span');
                    equation.className = 'dash-calculator-history-expression';
                    equation.textContent = item.expression;
                    const result = document.createElement('span');
                    result.className = 'dash-calculator-history-result';
                    result.textContent = item.result;
                    const time = document.createElement('span');
                    time.className = 'dash-calculator-history-time';
                    const elapsed = Math.max(0, Date.now() - Number(item.timestamp || Date.now()));
                    const minutes = Math.floor(elapsed / 60000);
                    time.textContent = minutes < 1 ? 'Just now' : minutes < 60 ? minutes + (minutes === 1 ? ' min ago' : ' mins ago') : 'Today';
                    details.append(equation, time);
                    button.append(details, result);
                    row.appendChild(button);
                    historyList.appendChild(row);
                });
            }
            function setHistoryView(showHistory) {
                if (!historyPanel || !mainView) return;
                mainView.hidden = showHistory;
                historyPanel.hidden = !showHistory;
                panel.classList.toggle('is-history-view', showHistory);
                mainView.classList.remove('is-returning');
                if (!showHistory) {
                    void mainView.offsetWidth;
                    mainView.classList.add('is-returning');
                }
                if (showHistory) renderHistory();
            }
            function saveHistory() {
                try { window.localStorage.setItem(historyStorageKey, JSON.stringify(history.slice(0, 5))); } catch (error) { /* History remains available until this page closes. */ }
                renderHistory();
            }
            function setOpen(open) {
                if (open) hideRupioTooltip();
                setHistoryView(false);
                calculator.classList.toggle('is-open', open);
                toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
                toggle.setAttribute('aria-label', open ? 'Close calculator' : 'Open calculator');
                panel.setAttribute('aria-hidden', open ? 'false' : 'true');
                panel.toggleAttribute('inert', !open);
            }
            function reset() {
                current = '0'; stored = null; operator = null; replaceCurrent = false; justEvaluated = false; render();
            }
            function enterDigit(digit) {
                if (current === 'Error' || replaceCurrent || justEvaluated) {
                    current = digit; replaceCurrent = false; justEvaluated = false;
                } else if (current.replace('-', '').replace('.', '').length < 12) {
                    current = current === '0' ? digit : current + digit;
                }
                render();
            }
            function enterDecimal() {
                if (current === 'Error' || replaceCurrent || justEvaluated) { current = '0'; replaceCurrent = false; justEvaluated = false; }
                if (!current.includes('.')) current += '.';
                render();
            }
            function calculate(left, right, op) {
                if (op === '+') return left + right;
                if (op === '-') return left - right;
                if (op === '*') return left * right;
                if (op === '/') return right === 0 ? NaN : left / right;
                return right;
            }
            function chooseOperator(nextOperator) {
                if (current === 'Error') reset();
                const number = Number(current);
                if (operator && stored !== null && !replaceCurrent) {
                    const result = calculate(stored, number, operator);
                    current = displayNumber(result);
                    if (current === 'Error') { stored = null; operator = null; render(); return; }
                    stored = Number(current);
                } else if (stored === null || justEvaluated) {
                    stored = number;
                }
                operator = nextOperator; replaceCurrent = true; justEvaluated = false; render();
            }
            function equals() {
                if (!operator || stored === null || current === 'Error') return;
                const left = displayNumber(stored);
                const right = displayNumber(Number(current));
                const activeOperator = operator;
                const result = calculate(stored, Number(current), operator);
                current = displayNumber(result);
                if (current !== 'Error') {
                    const symbol = { '+': '+', '-': '−', '*': '×', '/': '÷' }[activeOperator];
                    history.unshift({ expression: left + ' ' + symbol + ' ' + right, result: current, timestamp: Date.now() });
                    history = history.slice(0, 5);
                    saveHistory();
                }
                stored = null; operator = null; replaceCurrent = true; justEvaluated = true; render();
            }
            function handleAction(action) {
                if (action === 'clear') reset();
                else if (action === 'backspace') {
                    if (current === 'Error' || replaceCurrent || justEvaluated) current = '0';
                    else current = current.length <= 1 || (current.length === 2 && current.startsWith('-')) ? '0' : current.slice(0, -1);
                    replaceCurrent = false; justEvaluated = false; render();
                } else if (action === 'decimal') enterDecimal();
                else if (action === 'double-zero') { enterDigit('0'); if (current !== 'Error' && !replaceCurrent && !justEvaluated && current.length < 12) enterDigit('0'); }
                else if (action === 'percent') { current = displayNumber(Number(current) / 100); replaceCurrent = false; justEvaluated = false; render(); }
                else if (action === 'equals') equals();
            }

            calculator.addEventListener('click', function (event) {
                const button = event.target.closest('button');
                if (!button || !calculator.contains(button)) return;
                if (button === toggle) { setOpen(!calculator.classList.contains('is-open')); return; }
                if (button.hasAttribute('data-calculator-show-history')) { setHistoryView(true); return; }
                if (button.hasAttribute('data-calculator-back')) { setHistoryView(false); return; }
                if (button.hasAttribute('data-calculator-history-clear')) { history = []; saveHistory(); return; }
                if (button.hasAttribute('data-calculator-history-result')) {
                    current = button.getAttribute('data-calculator-history-result');
                    stored = null; operator = null; replaceCurrent = true; justEvaluated = true; render(); setHistoryView(false); return;
                }
                if (button.hasAttribute('data-calculator-digit')) enterDigit(button.getAttribute('data-calculator-digit'));
                else if (button.hasAttribute('data-calculator-operator')) chooseOperator(button.getAttribute('data-calculator-operator'));
                else if (button.hasAttribute('data-calculator-action')) handleAction(button.getAttribute('data-calculator-action'));
            });
            calculator.__rupioCalculatorSetOpen = setOpen;
            calculator.__rupioCalculatorKey = function (event) {
                if (!calculator.classList.contains('is-open') || event.altKey || event.ctrlKey || event.metaKey) return;
                const focused = document.activeElement;
                if (focused && focused.matches('input, textarea, select, [contenteditable="true"]')) return;
                if (/^[0-9]$/.test(event.key)) enterDigit(event.key);
                else if (event.key === '.') enterDecimal();
                else if (['+', '-', '*', '/'].includes(event.key)) chooseOperator(event.key);
                else if (event.key === 'Enter' || event.key === '=') equals();
                else if (event.key === 'Backspace') handleAction('backspace');
                else if (event.key === 'Escape') {
                    if (historyPanel && !historyPanel.hidden) setHistoryView(false);
                    else { setOpen(false); toggle.focus(); }
                }
                else if (event.key === '%') handleAction('percent');
                else return;
                event.preventDefault();
            };
            render();
            renderHistory();
        });
        if (!document.__rupioCalculatorGlobalEvents) {
            document.__rupioCalculatorGlobalEvents = true;
            document.addEventListener('click', function (event) {
                document.querySelectorAll('[data-calculator].is-open').forEach(function (calculator) {
                    if (!calculator.contains(event.target)) calculator.__rupioCalculatorSetOpen(false);
                });
            });
            document.addEventListener('keydown', function (event) {
                document.querySelectorAll('[data-calculator]').forEach(function (calculator) {
                    if (calculator.__rupioCalculatorKey) calculator.__rupioCalculatorKey(event);
                });
            });
        }
    }

    function readNotificationKeys(storageKey) {
        try {
            const keys = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
            return Array.isArray(keys) ? keys : [];
        } catch (error) {
            return [];
        }
    }

    function writeNotificationKeys(storageKey, keys) {
        try {
            window.localStorage.setItem(storageKey, JSON.stringify(keys.slice(-100)));
        } catch (error) {
            // Notifications still work for the current page without storage.
        }
    }

    function notificationStorageKey(bell, suffix) {
        return 'rupio_notification_' + suffix + '_' + (bell.dataset.notificationUser || 'default') + '_v1';
    }

    function syncNotificationBell(bell) {
        const items = Array.from(bell.querySelectorAll('[data-notification-item]'));
        const dot = bell.querySelector('[data-notification-dot]');
        const markRead = bell.querySelector('[data-notification-mark-read]');
        const readKeys = new Set(readNotificationKeys(notificationStorageKey(bell, 'read')));
        const seenKeys = new Set(readNotificationKeys(notificationStorageKey(bell, 'seen')));
        let hasUnread = false;
        let hasNew = false;

        items.forEach(function (item) {
            const key = item.dataset.notificationKey || '';
            const isUnread = key && !readKeys.has(key);
            item.classList.toggle('is-unread', Boolean(isUnread));
            item.setAttribute('aria-label', isUnread ? 'Unread notification' : 'Read notification');
            if (isUnread) hasUnread = true;
            if (key && !seenKeys.has(key)) {
                hasNew = true;
                seenKeys.add(key);
            }
        });

        if (dot) dot.hidden = !hasUnread;
        if (markRead) markRead.disabled = !hasUnread;
        if (hasNew) bell.querySelector('[data-notification-trigger]')?.classList.add('is-new');
        writeNotificationKeys(notificationStorageKey(bell, 'seen'), Array.from(seenKeys));
    }

    function initNotificationBells(root) {
        const container = root || document;
        const bells = [];
        if (container.nodeType === Node.ELEMENT_NODE && container.matches('[data-notification-bell]')) bells.push(container);
        if (container.querySelectorAll) bells.push.apply(bells, container.querySelectorAll('[data-notification-bell]'));
        bells.forEach(function (bell) {
            if (bell.dataset.notificationInitialized === '1') return;
            bell.dataset.notificationInitialized = '1';
            syncNotificationBell(bell);
        });
    }

    function setNotificationOpen(bell, isOpen) {
        if (!bell) return;
        const trigger = bell.querySelector('[data-notification-trigger]');
        const panel = bell.querySelector('[data-notification-panel]');
        bell.classList.toggle('is-open', isOpen);
        if (trigger) trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (panel) {
            panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
            if (isOpen) panel.removeAttribute('inert');
            else panel.setAttribute('inert', '');
        }
    }

    document.addEventListener('click', function (event) {
        const trigger = event.target.closest('[data-notification-trigger]');
        if (trigger) {
            const bell = trigger.closest('[data-notification-bell]');
            const shouldOpen = !bell.classList.contains('is-open');
            document.querySelectorAll('[data-notification-bell].is-open').forEach(function (otherBell) {
                if (otherBell !== bell) setNotificationOpen(otherBell, false);
            });
            setNotificationOpen(bell, shouldOpen);
            return;
        }

        const markRead = event.target.closest('[data-notification-mark-read]');
        if (markRead) {
            const bell = markRead.closest('[data-notification-bell]');
            const readKeys = new Set(readNotificationKeys(notificationStorageKey(bell, 'read')));
            bell.querySelectorAll('[data-notification-item]').forEach(function (item) {
                if (item.dataset.notificationKey) readKeys.add(item.dataset.notificationKey);
            });
            writeNotificationKeys(notificationStorageKey(bell, 'read'), Array.from(readKeys));
            syncNotificationBell(bell);
            return;
        }

        if (!event.target.closest('[data-notification-bell]')) {
            document.querySelectorAll('[data-notification-bell].is-open').forEach(function (bell) {
                setNotificationOpen(bell, false);
            });
        }
    });

    window.addEventListener('pagehide', function () {
        document.querySelectorAll('[data-notification-bell].is-open').forEach(function (bell) {
            setNotificationOpen(bell, false);
        });
    });

    // Responsive mobile sidebar toggle & smooth PJAX navigation
    const sidebar = document.getElementById('appSidebar');
    const sidebarOverlay = document.getElementById('sidebarOverlay');
    const sidebarToggle = document.getElementById('sidebarToggle');
    const sidebarClose = document.getElementById('sidebarClose');
    const sidebarBrandLink = document.getElementById('sidebarBrandLink');
    const sidebarNavList = document.getElementById('sidebarNavList');
    const sidebarActivePill = document.getElementById('sidebarActivePill');
    const mobileBottomNav = document.querySelector('.mobile-bottom-nav');
    const mainContent = document.getElementById('mainContent');
    const pageSkeletonTemplates = Array.from(document.querySelectorAll('template[data-page-skeleton]'));
    const profileDock = document.getElementById('sidebarProfileDock');
    const profileDockTrigger = document.getElementById('profileDockTrigger');
    const profileDockMenuToggle = document.getElementById('profileDockMenuToggle');
    const profileDockPopover = document.getElementById('profileDockPopover');
    const profileCurrencyControl = document.getElementById('profileCurrencyControl');
    const profileCurrencyToggle = document.getElementById('profileCurrencyToggle');
    const profileCurrencyOptions = document.getElementById('profileCurrencyOptions');
    const profileCurrencyCurrent = document.getElementById('profileCurrencyCurrent');
    const profileCurrencyChoices = profileCurrencyOptions
        ? Array.from(profileCurrencyOptions.querySelectorAll('[data-currency]'))
        : [];
    const CURRENCY_STORAGE_KEY = 'rupio_currency_' + (profileDock ? profileDock.dataset.userId : 'default');
    const SIDEBAR_STORAGE_KEY = 'rupio_sidebar_collapsed';
    const NAV_TRANSITION_KEY = 'rupio_nav_transition';
    const NAV_LAST_ACTIVE_KEY = 'rupio_nav_last_active';
    let activeNavController = null;
    let activeNavTarget = null;
    let activeNavSkeletonTimer = null;
    let pendingMobileNavLink = null;

    function mobileNavLinkForUrl(url, doc) {
        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (!mobileNav) return null;

        const docActive = doc && doc.querySelector('.mobile-bottom-nav-link[aria-current="page"]');
        if (docActive) {
            const href = docActive.getAttribute('href');
            const matchingDocLink = Array.from(mobileNav.querySelectorAll('.mobile-bottom-nav-link')).find(function (link) {
                return link.getAttribute('href') === href;
            });
            if (matchingDocLink) return matchingDocLink;
        }

        try {
            const path = new URL(url, window.location.origin).pathname;
            let targetPath = path;
            if (path.startsWith('/categories/')) targetPath = '/budget/';
            else if (path.startsWith('/transactions/')) targetPath = '/transactions/';
            else if (path.startsWith('/budget/')) targetPath = '/budget/';
            else if (path.startsWith('/reports/')) targetPath = '/reports/';
            else if (path.startsWith('/profile/') || path.startsWith('/change-password/')) targetPath = '/profile/';
            else if (path === '/') targetPath = '/';
            else return null;

            return Array.from(mobileNav.querySelectorAll('.mobile-bottom-nav-link')).find(function (link) {
                return new URL(link.href, window.location.origin).pathname === targetPath;
            }) || null;
        } catch (error) {
            return null;
        }
    }

    function positionMobileNavIndicator(link, animate) {
        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (!mobileNav || !link) return;
        const links = Array.from(mobileNav.querySelectorAll('.mobile-bottom-nav-link'));
        const index = links.indexOf(link);
        if (index < 0) return;

        const indicator = mobileNav.querySelector('.mobile-nav-active-indicator');
        if (indicator && !animate) {
            indicator.style.transition = 'none';
            mobileNav.style.setProperty('--mobile-nav-position', `${index * 100}%`);
            window.requestAnimationFrame(function () {
                indicator.style.transition = '';
            });
            return;
        }
        mobileNav.style.setProperty('--mobile-nav-position', `${index * 100}%`);
    }

    function setMobileNavigationPending(link) {
        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (!mobileNav || !link || !mobileNav.contains(link)) return;
        if (pendingMobileNavLink) pendingMobileNavLink.classList.remove('is-pending');
        pendingMobileNavLink = link;
        link.classList.add('is-pending');
        positionMobileNavIndicator(link, true);
    }

    function syncMobileNavigation(doc, url, animate) {
        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (!mobileNav) return;
        const links = Array.from(mobileNav.querySelectorAll('.mobile-bottom-nav-link'));
        const activeLink = mobileNavLinkForUrl(url || window.location.href, doc);
        if (!activeLink) return;

        links.forEach(function (link) {
            const isActive = link === activeLink;
            link.classList.toggle('is-active', isActive);
            link.classList.remove('is-pending');
            if (isActive) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
        });
        pendingMobileNavLink = null;
        positionMobileNavIndicator(activeLink, animate !== false);
    }

    function findPageSkeleton(url) {
        try {
            const targetPath = new URL(url, window.location.href).pathname;
            const normalizePath = function (path) { return path === '/' ? '/' : (path.endsWith('/') ? path : path + '/'); };
            return pageSkeletonTemplates.find(function (template) {
                return normalizePath(template.dataset.skeletonPath || '/') === normalizePath(targetPath);
            }) || null;
        } catch (error) {
            return null;
        }
    }

    function bindPageLoadRetry(url) {
        const retryButton = mainContent && mainContent.querySelector('[data-page-load-retry]');
        if (!retryButton || retryButton.dataset.pageRetryBound === '1') return;
        retryButton.dataset.pageRetryBound = '1';
        retryButton.addEventListener('click', function () { softNavigate(url); });
    }

    function showPageLoading(url, template) {
        if (!mainContent || !template) return;
        const isDashboard = template.dataset.pageSkeleton === 'dashboard';
        mainContent.classList.remove('is-page-entering', 'is-page-leaving', 'is-dashboard-loading', 'is-dashboard-load-error', 'is-page-skeleton-loading', 'is-page-skeleton-error');
        mainContent.classList.add('is-page-skeleton-loading');
        if (isDashboard) mainContent.classList.add('is-dashboard-loading');
        mainContent.setAttribute('aria-busy', 'true');
        mainContent.replaceChildren(template.content.cloneNode(true));
        bindPageLoadRetry(url);
    }

    function showPageLoadError(url, template) {
        if (!mainContent) return;
        const skeletonContent = mainContent.querySelector('[data-page-skeleton-content]');
        const errorPanel = mainContent.querySelector('[data-page-load-error]');
        const loadingShell = mainContent.firstElementChild;
        if (skeletonContent) skeletonContent.hidden = true;
        if (errorPanel) errorPanel.hidden = false;
        if (loadingShell) {
            loadingShell.setAttribute('aria-busy', 'false');
            loadingShell.setAttribute('aria-live', 'off');
        }
        mainContent.classList.remove('is-page-leaving', 'is-dashboard-loading', 'is-page-skeleton-loading');
        mainContent.classList.add('is-page-skeleton-error');
        if (template && template.dataset.pageSkeleton === 'dashboard') mainContent.classList.add('is-dashboard-load-error');
        mainContent.setAttribute('aria-busy', 'false');
        bindPageLoadRetry(url);
    }

    function updateActivePill(animate) {
        if (!sidebarNavList || !sidebarActivePill) {
            return;
        }
        const activeLink = sidebarNavList.querySelector('.nav-item:not(.d-none) .nav-link.active');
        if (!activeLink) {
            sidebarActivePill.style.opacity = '0';
            return;
        }
        sidebarNavList.classList.add('has-sliding-pill');
        if (!animate) {
            sidebarActivePill.style.transition = 'none';
        }
        sidebarActivePill.style.height = activeLink.offsetHeight + 'px';
        sidebarActivePill.style.transform = 'translate3d(0, ' + activeLink.offsetTop + 'px, 0)';
        sidebarActivePill.style.opacity = '1';
        if (!animate) {
            sidebarActivePill.offsetHeight;
            window.requestAnimationFrame(function () {
                sidebarActivePill.style.transition = '';
            });
        }
        try {
            window.sessionStorage.setItem(NAV_LAST_ACTIVE_KEY, String(activeLink.offsetTop));
        } catch (e) {
            // Ignore storage errors
        }
    }

    function triggerLinkTransition(targetLink) {
        if (!sidebarNavList || !targetLink) {
            return;
        }
        const currentActive = sidebarNavList.querySelector('.nav-link.active');
        const fromTop = currentActive ? currentActive.offsetTop : targetLink.offsetTop;
        const toTop = targetLink.offsetTop;

        try {
            window.sessionStorage.setItem(NAV_TRANSITION_KEY, JSON.stringify({
                fromTop: fromTop,
                toTop: toTop,
                ts: Date.now(),
            }));
            window.sessionStorage.setItem(NAV_LAST_ACTIVE_KEY, String(toTop));
        } catch (e) {
            // Ignore storage errors
        }

        if (currentActive && currentActive !== targetLink) {
            currentActive.classList.remove('active');
        }
        targetLink.classList.add('active');
        updateActivePill(true);
    }

    function syncSidebarActiveFromDocument(doc, fallbackUrl) {
        if (!sidebarNavList) {
            return;
        }
        let targetHref = null;
        if (doc) {
            const fetchedActive = doc.querySelector('#sidebarNavList .nav-link.active');
            if (fetchedActive) {
                targetHref = fetchedActive.getAttribute('href');
            }
        }
        const links = Array.from(sidebarNavList.querySelectorAll('.nav-link'));
        let matchedLink = null;
        if (targetHref) {
            matchedLink = links.find(function (el) {
                return el.getAttribute('href') === targetHref;
            }) || null;
        }
        if (!matchedLink && fallbackUrl) {
            try {
                const path = new URL(fallbackUrl, window.location.origin).pathname;
                matchedLink = links.find(function (el) {
                    return el.pathname === path;
                }) || null;
            } catch (e) {
                matchedLink = null;
            }
        }
        if (matchedLink && !matchedLink.classList.contains('active')) {
            triggerLinkTransition(matchedLink);
        }
    }

    function shouldSoftNavigate(anchor, event) {
        if (!anchor || !mainContent || !window.fetch || !window.DOMParser || !window.history || !window.history.pushState) {
            return false;
        }
        if (event && (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)) {
            return false;
        }
        const targetAttr = anchor.getAttribute('target');
        if ((targetAttr && targetAttr !== '_self') || anchor.hasAttribute('download')) {
            return false;
        }
        const rawHref = anchor.getAttribute('href');
        if (!rawHref || rawHref.charAt(0) === '#') {
            return false;
        }
        let parsedUrl;
        try {
            parsedUrl = new URL(anchor.href, window.location.origin);
        } catch (e) {
            return false;
        }
        if (parsedUrl.origin !== window.location.origin) {
            return false;
        }
        if (parsedUrl.pathname.indexOf('/reports/export') === 0 || parsedUrl.pathname.indexOf('/profile/export-data') === 0 || parsedUrl.pathname.indexOf('/admin') === 0 || parsedUrl.pathname.indexOf('/control/') === 0 || parsedUrl.pathname.indexOf('/logout') === 0) {
            return false;
        }
        return Boolean(findPageSkeleton(parsedUrl.href));
    }

    function softNavigate(url, options) {
        const opts = options || {};
        const pageSkeleton = findPageSkeleton(url);
        closeRegisteredDropdowns();
        if (!mainContent) {
            window.location.href = url;
            return;
        }

        const nextUrl = new URL(url, window.location.href);
        const nextFull = nextUrl.pathname + nextUrl.search;
        const currentFull = window.location.pathname + window.location.search;
        const scrollYAtNavigation = window.scrollY;
        if (!opts.isPopState && !opts.force && nextFull === currentFull && !activeNavController) return;
        if (activeNavController && activeNavTarget === nextFull) return;

        // Live date changes navigate without a form submit or an outside click.
        closeMobileFilters();
        if (activeNavController) {
            if (activeNavSkeletonTimer !== null) window.clearTimeout(activeNavSkeletonTimer);
            activeNavController.abort();
        }
        const controller = new AbortController();
        activeNavController = controller;
        activeNavTarget = nextFull;

        if (opts.sourceNavLink) {
            if (opts.sourceNavLink.closest('#sidebarNavList')) {
                triggerLinkTransition(opts.sourceNavLink);
            }
        }

        if (opts.mobileNavLink) {
            setMobileNavigationPending(opts.mobileNavLink);
        } else if (opts.isPopState) {
            setMobileNavigationPending(mobileNavLinkForUrl(nextFull, null));
        }
        if (isGlassModalOpen()) closeGlassModal({ immediate: true, restoreFocus: false });
        mainContent.classList.remove('is-page-entering', 'is-page-leaving');
        mainContent.setAttribute('aria-busy', 'true');

        let skeletonShown = false;
        activeNavSkeletonTimer = pageSkeleton ? window.setTimeout(function () {
            if (activeNavController !== controller) return;
            activeNavSkeletonTimer = null;
            skeletonShown = true;
            showPageLoading(url, pageSkeleton);
        }, 150) : null;

        const fetchPage = window.fetch(url, {
            credentials: 'same-origin',
            signal: controller.signal,
            headers: {
                'X-Requested-With': 'Rupio-PJAX',
            },
        }).then(function (response) {
            if (!response.ok) {
                throw new Error('HTTP ' + response.status);
            }
            return response.text().then(function (html) {
                return { html: html, finalUrl: response.url || url };
            });
        });

        fetchPage.then(function (pageData) {
            if (activeNavController !== controller) {
                return;
            }
            if (activeNavSkeletonTimer !== null) window.clearTimeout(activeNavSkeletonTimer);
            activeNavSkeletonTimer = null;
            const parser = new window.DOMParser();
            const doc = parser.parseFromString(pageData.html, 'text/html');
            const nextMain = doc.getElementById('mainContent');

            if (!nextMain) {
                activeNavController = null;
                activeNavTarget = null;
                window.location.assign(pageData.finalUrl);
                return;
            }

            if (doc.title) {
                document.title = doc.title;
            }

            adoptToastNotifications(doc);

            const finalUrl = new URL(pageData.finalUrl, window.location.origin);
            if (!opts.isPopState) {
                const responseFull = finalUrl.pathname + finalUrl.search;
                if (currentFull !== responseFull) {
                    const currentState = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
                    window.history.replaceState({ ...currentState, rupioScrollY: scrollYAtNavigation }, '', window.location.href);
                    window.history.pushState({ rupioUrl: pageData.finalUrl }, '', pageData.finalUrl);
                }
            }

            syncSidebarActiveFromDocument(doc, pageData.finalUrl);
            syncMobileNavigation(doc, pageData.finalUrl, true);
            if (opts.isPopState) {
                const previousScroll = window.history.state && Number(window.history.state.rupioScrollY);
                window.scrollTo({ top: Number.isFinite(previousScroll) ? previousScroll : 0, behavior: 'auto' });
            } else if (!opts.preserveScroll) {
                window.scrollTo({ top: 0, behavior: 'auto' });
            }
            mainContent.classList.remove('is-page-leaving', 'is-dashboard-loading', 'is-dashboard-load-error', 'is-page-skeleton-loading', 'is-page-skeleton-error');
            mainContent.setAttribute('aria-busy', 'false');
            mainContent.querySelectorAll('canvas').forEach(destroyExistingChart);
            mainContent.innerHTML = nextMain.innerHTML;
            window.requestAnimationFrame(function () {
                if (mainContent.isConnected) mainContent.classList.add('is-page-entering');
            });

            initPageFeatures(mainContent);
            autoOpenGlassModalIfNeeded(mainContent);
            activeNavController = null;
            activeNavTarget = null;
        }).catch(function (err) {
            if (activeNavController !== controller) return;
            if (activeNavSkeletonTimer !== null) window.clearTimeout(activeNavSkeletonTimer);
            activeNavSkeletonTimer = null;
            if (err && err.name === 'AbortError') {
                activeNavController = null;
                activeNavTarget = null;
                mainContent.classList.remove('is-page-leaving');
                mainContent.setAttribute('aria-busy', 'false');
                return;
            }
            syncSidebarActiveFromDocument(document, window.location.href);
            syncMobileNavigation(document, window.location.href, true);
            if (pageSkeleton && skeletonShown) {
                activeNavController = null;
                activeNavTarget = null;
                showPageLoadError(url, pageSkeleton);
                return;
            }
            activeNavController = null;
            activeNavTarget = null;
            mainContent.removeAttribute('aria-busy');
            window.location.assign(url);
        });
    }

    function isDesktopOrTablet() {
        return window.innerWidth >= 768;
    }

    function syncTooltips(isCollapsed) {
        prepareTooltips(document);
        if (!isCollapsed || !isDesktopOrTablet()) hideRupioTooltip();
    }

    function syncBrandAccessibility(isCollapsed) {
        if (!sidebarBrandLink) {
            return;
        }
        if (!isDesktopOrTablet()) {
            sidebarBrandLink.setAttribute('aria-label', 'Close navigation');
            sidebarBrandLink.removeAttribute('title');
            return;
        }
        if (isCollapsed) {
            sidebarBrandLink.setAttribute('aria-label', 'Expand sidebar');
            sidebarBrandLink.setAttribute('title', 'Expand sidebar');
        } else {
            sidebarBrandLink.setAttribute('aria-label', 'Collapse sidebar');
            sidebarBrandLink.setAttribute('title', 'Collapse sidebar');
        }
    }

    function setCollapsed(collapsed) {
        document.body.classList.toggle('sidebar-collapsed', collapsed);
        try {
            window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
        } catch (e) {
            // Ignore storage errors in restricted browsing modes
        }
        syncBrandAccessibility(collapsed);
        syncTooltips(collapsed);
    }

    function closeSidebar() {
        if (sidebar) {
            sidebar.classList.remove('open');
        }
        if (sidebarOverlay) {
            sidebarOverlay.classList.remove('show');
        }
    }

    function setProfilePopoverOpen(isOpen, restoreFocus) {
        if (!profileDock || !profileDockPopover) {
            return;
        }
        window.clearTimeout(profileDockPopover.__rupioCloseTimer);
        profileDockPopover.__rupioClosing = !isOpen;
        if (!isOpen) {
            profileDockPopover.__rupioCloseTimer = window.setTimeout(function () {
                profileDockPopover.__rupioClosing = false;
            }, dropdownMotionDelay());
        }
        profileDockPopover.classList.toggle('is-open', isOpen);
        profileDockPopover.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
        profileDockPopover.toggleAttribute('inert', !isOpen);
        if (profileDockTrigger) {
            profileDockTrigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        }
        if (profileDockMenuToggle) {
            profileDockMenuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        }
        if (!isOpen && typeof setCurrencyOptionsOpen === 'function') {
            setCurrencyOptionsOpen(false);
        }
        if (!isOpen && restoreFocus && profileDockTrigger) {
            profileDockTrigger.focus();
        }
    }

    function toggleProfilePopover() {
        if (profileDockPopover) {
            const record = dropdownRegistry.find(function (item) { return item.panel === profileDockPopover; });
            if (record) {
                toggleRegisteredDropdown(record);
            } else {
                setProfilePopoverOpen(!profileDockPopover.classList.contains('is-open'));
            }
        }
    }

    function setCurrencyOptionsOpen(isOpen, restoreFocus) {
        if (!profileCurrencyOptions || !profileCurrencyToggle) {
            return;
        }
        window.clearTimeout(profileCurrencyOptions.__rupioCloseTimer);
        profileCurrencyOptions.__rupioClosing = !isOpen;
        if (!isOpen) {
            profileCurrencyOptions.__rupioCloseTimer = window.setTimeout(function () {
                profileCurrencyOptions.__rupioClosing = false;
            }, dropdownMotionDelay());
        }
        profileCurrencyOptions.classList.toggle('is-open', isOpen);
        profileCurrencyOptions.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
        profileCurrencyOptions.toggleAttribute('inert', !isOpen);
        profileCurrencyToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (!isOpen && restoreFocus) {
            profileCurrencyToggle.focus();
        }
    }

    registerDropdown(
        profileDockPopover,
        profileDockTrigger || profileDockMenuToggle,
        function () { return Boolean(profileDockPopover && profileDockPopover.classList.contains('is-open')); },
        setProfilePopoverOpen
    );
    if (profileDockTrigger && profileDockMenuToggle) {
        registerDropdown(profileDockPopover, profileDockMenuToggle, function () {
            return profileDockPopover.classList.contains('is-open');
        }, setProfilePopoverOpen);
    }
    registerDropdown(
        profileCurrencyOptions,
        profileCurrencyToggle,
        function () { return Boolean(profileCurrencyOptions && profileCurrencyOptions.classList.contains('is-open')); },
        setCurrencyOptionsOpen
    );

    function selectCurrency(currencyCode, persist) {
        const selectedOption = profileCurrencyChoices.find(function (option) {
            return option.dataset.currency === currencyCode;
        });
        if (!selectedOption) {
            return;
        }
        profileCurrencyChoices.forEach(function (option) {
            const isSelected = option === selectedOption;
            option.classList.toggle('is-selected', isSelected);
            option.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
        });
        if (profileCurrencyCurrent) {
            profileCurrencyCurrent.textContent = currencyCode;
        }
        if (profileCurrencyToggle) {
            profileCurrencyToggle.setAttribute('aria-label', 'Choose currency, currently ' + currencyCode);
        }
        if (persist) {
            try {
                window.localStorage.setItem(CURRENCY_STORAGE_KEY, currencyCode);
            } catch (e) {
                // Keep the current selection for this page if storage is unavailable.
            }
        }
    }

    if (profileCurrencyChoices.length) {
        let savedCurrency = 'INR';
        let storedCurrency = null;
        try {
            storedCurrency = window.localStorage.getItem(CURRENCY_STORAGE_KEY);
            if (profileCurrencyChoices.some(function (option) { return option.dataset.currency === storedCurrency; })) {
                savedCurrency = storedCurrency;
            }
        } catch (e) {
            // Use INR when storage is unavailable.
        }
        const profilePage = document.querySelector('.profile-page[data-preferred-currency]');
        const profileCurrency = profilePage && profilePage.dataset.preferredCurrency;
        const hasSavedProfileCurrency = profilePage && profilePage.dataset.preferencesCreated !== 'true';
        if (hasSavedProfileCurrency && profileCurrencyChoices.some(function (option) { return option.dataset.currency === profileCurrency; })) {
            savedCurrency = profileCurrency;
            try {
                window.localStorage.setItem(CURRENCY_STORAGE_KEY, savedCurrency);
            } catch (e) {
                // The profile selection remains available from the server on the next page load.
            }
        }
        if (profilePage && profilePage.dataset.preferencesCreated === 'true' && storedCurrency) {
            const currencyOption = profilePage.querySelector('.profile-currency-menu .transactions-filter-select-option[data-value="' + storedCurrency + '"]');
            const currencyInput = profilePage.querySelector('#preferredCurrencyValue');
            const currencyLabel = profilePage.querySelector('.profile-currency-field .transactions-filter-select-value');
            const currencySummarySymbol = profilePage.querySelector('[data-profile-currency-symbol]');
            const currencySummaryCode = profilePage.querySelector('[data-profile-currency-code]');
            if (currencyOption && currencyInput && currencyLabel) {
                currencyInput.value = storedCurrency;
                currencyLabel.textContent = currencyOption.textContent.trim().split(/\s+/).slice(0, 2).join(' ');
                profilePage.querySelectorAll('.profile-currency-menu .transactions-filter-select-option').forEach(function (option) {
                    option.setAttribute('aria-selected', option === currencyOption ? 'true' : 'false');
                });
                const symbols = { INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', AUD: 'A$' };
                if (currencySummarySymbol) currencySummarySymbol.textContent = symbols[storedCurrency] || '₹';
                if (currencySummaryCode) currencySummaryCode.textContent = storedCurrency;
            }
        }
        selectCurrency(savedCurrency, false);
        profileCurrencyChoices.forEach(function (option) {
            option.addEventListener('click', function () {
                selectCurrency(option.dataset.currency, true);
                setCurrencyOptionsOpen(false);
            });
        });
    }

    // â”€â”€ Global Liquid Glass Modal System â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const glassModalOverlay = document.getElementById('rupioGlassModalOverlay');
    const glassModal = document.getElementById('rupioGlassModal');
    const glassModalIcon = document.getElementById('rupioGlassModalIcon');
    const glassModalTitle = document.getElementById('rupioGlassModalTitle');
    const glassModalBody = document.getElementById('rupioGlassModalBody');
    const glassModalClose = document.getElementById('rupioGlassModalClose');

    const GLASS_MODAL_PATH_PREFIXES = [
        '/transactions/add/',
        '/transactions/edit/',
        '/transactions/delete/',
        '/categories/add/',
        '/categories/edit/',
        '/categories/delete/',
        '/budget/set/',
        '/budget/delete/',
        '/change-password/',
    ];

    const GLASS_MODAL_ICONS = {
        transaction: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16V4m0 0-3 3m3-3 3 3"></path><path d="M17 8v12m0 0 3-3m-3 3-3-3"></path></svg>',
        category: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>',
        budget: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="2.5"></rect><path d="M16 12.5h.01M3 10h18"></path></svg>',
        lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="9" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path></svg>',
        user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>',
        sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="2" y1="14" x2="6" y2="14"></line><line x1="10" y1="8" x2="14" y2="8"></line><line x1="18" y1="16" x2="22" y2="16"></line></svg>',
        signout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>',
        danger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    };

    let activeGlassModalUrl = '';
    let activeGlassModalTemplateId = '';
    let activeGlassModalTrigger = null;
    let glassModalFetchController = null;
    let glassModalCloseTimer = null;
    let pointerDownOnGlassOverlay = false;

    function glassModalMotionDelay() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240;
    }

    function isGlassModalOpen() {
        return Boolean(glassModalOverlay && !glassModalOverlay.hidden && glassModalOverlay.classList.contains('is-open'));
    }

    function isGlassModalPathname(pathname) {
        return GLASS_MODAL_PATH_PREFIXES.some(function (prefix) {
            return pathname.indexOf(prefix) === 0;
        });
    }

    function isGlassModalAnchor(anchor, event) {
        if (!anchor || !glassModalOverlay || !window.fetch || !window.DOMParser) {
            return false;
        }
        if (anchor.hasAttribute('data-glass-modal-cancel') || anchor.closest('.glass-modal-standalone')) {
            return false;
        }
        if (event && (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)) {
            return false;
        }
        const rawHref = anchor.getAttribute('href');
        if (!rawHref || rawHref.charAt(0) === '#') {
            return false;
        }
        let parsedUrl;
        try {
            parsedUrl = new URL(anchor.href, window.location.origin);
        } catch (e) {
            return false;
        }
        if (parsedUrl.origin !== window.location.origin) {
            return false;
        }
        return isGlassModalPathname(parsedUrl.pathname);
    }

    function applyGlassModalHeader(config) {
        if (glassModal) {
            glassModal.classList.remove('glass-modal--sm', 'glass-modal--md', 'glass-modal--lg');
            const size = config.size || 'md';
            glassModal.classList.add('glass-modal--' + size);
            glassModal.classList.toggle('glass-modal--signout', config.iconKey === 'signout');
        }
        if (glassModalTitle) {
            glassModalTitle.textContent = config.title || '';
        }
        if (glassModalIcon) {
            const iconKey = config.iconKey || '';
            const iconHtml = config.iconHtml || GLASS_MODAL_ICONS[iconKey] || '';
            glassModalIcon.className = 'glass-modal-icon';
            if (config.isDanger || iconKey === 'danger') {
                glassModalIcon.classList.add('glass-modal-icon--danger');
            } else {
                glassModalIcon.classList.add('glass-modal-icon--neutral');
            }
            glassModalIcon.innerHTML = iconHtml;
            glassModalIcon.hidden = !iconHtml;
        }
    }

    function getFocusableModalElements() {
        if (!glassModal) {
            return [];
        }
        return Array.from(glassModal.querySelectorAll(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )).filter(function (el) {
            return !el.classList.contains('glass-native-select') && el.offsetParent !== null;
        });
    }

    function focusInitialModalControl() {
        if (!glassModal) {
            return;
        }
        const firstErrorInput = glassModal.querySelector('.glass-field-error')?.closest('.glass-form-field')?.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), .transactions-filter-select-trigger');
        const firstFormControl = glassModalBody && glassModalBody.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), .transactions-filter-select-trigger, button[type="submit"], [data-glass-modal-cancel]');
        const target = firstErrorInput || firstFormControl || glassModalClose || glassModal;
        window.requestAnimationFrame(function () {
            if (target && typeof target.focus === 'function') {
                target.focus({ preventScroll: true });
            }
        });
    }

    function showGlassModalShell(triggerEl) {
        if (!glassModalOverlay || !glassModal) {
            return;
        }
        closeRegisteredDropdowns();
        window.clearTimeout(glassModalCloseTimer);
        if (triggerEl && triggerEl.nodeType === 1) {
            activeGlassModalTrigger = triggerEl;
        }
        const wasOpen = isGlassModalOpen();
        glassModalOverlay.hidden = false;
        glassModalOverlay.classList.remove('is-closing');
        glassModalOverlay.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('rupio-modal-open');
        document.body.classList.add('rupio-modal-open');
        if (!wasOpen) {
            void glassModalOverlay.offsetWidth;
        }
        glassModalOverlay.classList.add('is-open');
        glassModal.scrollTop = 0;
        focusInitialModalControl();
    }

    function finishGlassModalClose(restoreFocus) {
        if (!glassModalOverlay) {
            return;
        }
        glassModalOverlay.classList.remove('is-open', 'is-closing');
        glassModalOverlay.setAttribute('aria-hidden', 'true');
        glassModalOverlay.hidden = true;
        if (glassModalBody) {
            glassModalBody.innerHTML = '';
        }
        activeGlassModalUrl = '';
        activeGlassModalTemplateId = '';
        document.documentElement.classList.remove('rupio-modal-open');
        document.body.classList.remove('rupio-modal-open');
        if (restoreFocus && activeGlassModalTrigger && activeGlassModalTrigger.isConnected) {
            activeGlassModalTrigger.focus({ preventScroll: true });
        }
        activeGlassModalTrigger = null;
    }

    function closeGlassModal(options) {
        const opts = options || {};
        if (!glassModalOverlay || glassModalOverlay.hidden) {
            return;
        }
        closeRegisteredDropdowns();
        if (glassModalFetchController) {
            glassModalFetchController.abort();
            glassModalFetchController = null;
        }
        window.clearTimeout(glassModalCloseTimer);
        const delay = opts.immediate ? 0 : glassModalMotionDelay();
        if (!delay) {
            finishGlassModalClose(opts.restoreFocus !== false);
            return;
        }
        glassModalOverlay.classList.remove('is-open');
        glassModalOverlay.classList.add('is-closing');
        glassModalCloseTimer = window.setTimeout(function () {
            finishGlassModalClose(opts.restoreFocus !== false);
        }, delay);
    }

    function renderGlassModalFragment(fragment, sourceUrl) {
        if (!fragment || !glassModalBody) {
            return;
        }
        const sourceIcon = fragment.querySelector('.glass-modal-icon');
        const sourceBody = fragment.querySelector('[data-glass-modal-body]');
        applyGlassModalHeader({
            title: fragment.dataset.modalTitle || (fragment.querySelector('.glass-modal-title')?.textContent || '').trim(),
            size: fragment.dataset.modalSize || 'md',
            iconKey: fragment.dataset.modalIcon || '',
            iconHtml: sourceIcon ? sourceIcon.innerHTML : '',
            isDanger: Boolean(sourceIcon && sourceIcon.classList.contains('glass-modal-icon--danger')) || fragment.dataset.modalIcon === 'danger',
        });
        activeGlassModalUrl = sourceUrl || '';
        activeGlassModalTemplateId = '';
        glassModalBody.innerHTML = sourceBody ? sourceBody.innerHTML : fragment.innerHTML;
        glassModalBody.removeAttribute('aria-busy');
        initPageFeatures(glassModalBody);
    }

    function getGlassModalEditSkeleton(url) {
        try {
            const target = new URL(url, window.location.origin);
            if (target.pathname.indexOf('/transactions/edit/') === 0) {
                return { templateId: 'transactionEditSkeletonTemplate', title: 'Edit Transaction', size: 'lg', iconKey: 'transaction' };
            }
            if (target.pathname.indexOf('/categories/edit/') === 0) {
                return { templateId: 'categoryEditSkeletonTemplate', title: 'Edit Category', size: 'md', iconKey: 'category' };
            }
            if (target.pathname.indexOf('/budget/set/') === 0 && target.searchParams.has('budget')) {
                return { templateId: 'budgetEditSkeletonTemplate', title: 'Edit Budget', size: 'md', iconKey: 'budget' };
            }
        } catch (error) {
            return null;
        }
        return null;
    }

    function showGlassModalLoading(config, triggerEl) {
        const template = config && document.getElementById(config.templateId);
        if (!template || !glassModalBody) return false;
        applyGlassModalHeader(config);
        activeGlassModalUrl = '';
        activeGlassModalTemplateId = '';
        glassModalBody.replaceChildren(template.content.cloneNode(true));
        glassModalBody.setAttribute('aria-busy', 'true');
        showGlassModalShell(triggerEl);
        return true;
    }

    function showGlassModalLoadError(url, triggerEl) {
        if (!glassModalBody) return;
        glassModalBody.innerHTML = '<div class="glass-modal-load-error" role="alert"><span class="glass-modal-load-error-icon" aria-hidden="true"><i class="bi bi-cloud-slash"></i></span><h3>Details could not load</h3><p>Check your connection and try again.</p><button type="button" class="glass-btn-primary" data-glass-modal-retry>Retry</button></div>';
        glassModalBody.setAttribute('aria-busy', 'false');
        const retryButton = glassModalBody.querySelector('[data-glass-modal-retry]');
        if (retryButton) retryButton.addEventListener('click', function () { openGlassModalFromUrl(url, triggerEl); });
    }

    function openGlassModalFromTemplate(templateId, triggerEl) {
        const template = document.getElementById(templateId);
        if (!template || !glassModalBody) {
            return;
        }
        applyGlassModalHeader({
            title: template.dataset.modalTitle || '',
            size: template.dataset.modalSize || 'md',
            iconKey: template.dataset.modalIcon || '',
            isDanger: template.dataset.modalIcon === 'danger',
        });
        activeGlassModalUrl = '';
        activeGlassModalTemplateId = templateId;
        glassModalBody.innerHTML = '';
        glassModalBody.appendChild(template.content.cloneNode(true));
        initPageFeatures(glassModalBody);
        showGlassModalShell(triggerEl);
    }

    function openGlassModalFromUrl(url, triggerEl) {
        if (!glassModalOverlay || !window.fetch || !window.DOMParser) {
            window.location.href = url;
            return;
        }
        if (glassModalFetchController) {
            glassModalFetchController.abort();
        }
        const controller = new AbortController();
        glassModalFetchController = controller;
        const editSkeleton = getGlassModalEditSkeleton(url);
        if (editSkeleton) showGlassModalLoading(editSkeleton, triggerEl);

        window.fetch(url, {
            credentials: 'same-origin',
            signal: controller.signal,
            headers: {
                'X-Requested-With': 'Rupio-Modal',
            },
        }).then(function (response) {
            if (!response.ok) {
                throw new Error('HTTP ' + response.status);
            }
            return response.text().then(function (html) {
                return { html: html, finalUrl: response.url || url };
            });
        }).then(function (data) {
            if (glassModalFetchController !== controller) {
                return;
            }
            glassModalFetchController = null;
            const parser = new window.DOMParser();
            const doc = parser.parseFromString(data.html, 'text/html');
            const fragment = doc.querySelector('[data-glass-modal-fragment]');
            if (!fragment) {
                window.location.href = data.finalUrl;
                return;
            }
            renderGlassModalFragment(fragment, data.finalUrl);
            showGlassModalShell(triggerEl);
        }).catch(function (err) {
            if (err && err.name === 'AbortError') {
                return;
            }
            glassModalFetchController = null;
            if (editSkeleton) {
                showGlassModalLoadError(url, triggerEl);
                return;
            }
            window.location.href = url;
        });
    }

    function applyFetchedPageDocument(doc, finalUrl) {
        const nextMain = doc && doc.getElementById('mainContent');
        if (!nextMain || !mainContent) {
            window.location.href = finalUrl;
            return;
        }
        if (doc.title) {
            document.title = doc.title;
        }
        adoptToastNotifications(doc);
        const currentFull = window.location.pathname + window.location.search;
        const nextUrlObj = new URL(finalUrl, window.location.origin);
        const nextFull = nextUrlObj.pathname + nextUrlObj.search;
        if (window.history && window.history.pushState && currentFull !== nextFull) {
            window.history.pushState({ rupioUrl: finalUrl }, '', finalUrl);
        }
        syncSidebarActiveFromDocument(doc, finalUrl);
        mainContent.innerHTML = nextMain.innerHTML;
        initPageFeatures(mainContent);

        const nextProfile = nextMain.querySelector('.profile-page[data-preferred-currency]');
        if (nextProfile && nextProfile.dataset.preferredCurrency && typeof selectCurrency === 'function') {
            selectCurrency(nextProfile.dataset.preferredCurrency, true);
        }
    }

    function ensureToastRegion() {
        let region = document.getElementById('rupioToastRegion');
        if (region) return region;
        region = document.createElement('div');
        region.className = 'rupio-toast-region';
        region.id = 'rupioToastRegion';
        region.setAttribute('aria-label', 'Notifications');
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-relevant', 'additions');
        document.body.appendChild(region);
        return region;
    }

    function showAjaxToast(message, kind) {
        if (!message) return;
        const region = ensureToastRegion();
        const toast = document.createElement('article');
        toast.className = 'rupio-toast rupio-toast--' + (kind || 'success');
        toast.dataset.toast = '';
        toast.dataset.timeout = kind === 'error' ? '6000' : '4500';
        toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');
        toast.setAttribute('aria-atomic', 'true');
        toast.innerHTML = '<div class="rupio-toast-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 2.5 2.5L16 9"></path></svg></div><div class="rupio-toast-copy"><strong class="rupio-toast-title"></strong><p class="rupio-toast-message"></p></div><button class="rupio-toast-close" type="button" data-toast-close aria-label="Dismiss notification"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"></path></svg></button>';
        toast.querySelector('.rupio-toast-title').textContent = kind === 'error' ? 'Something went wrong' : 'Saved';
        toast.querySelector('.rupio-toast-message').textContent = message;
        region.appendChild(toast);
        initToastNotifications(region);
    }

    function showAjaxFormErrors(form, payload) {
        form.querySelectorAll('.glass-field-error, .ajax-field-error, .glass-modal-error-banner').forEach(function (node) { node.remove(); });
        form.querySelectorAll('[aria-invalid="true"]').forEach(function (node) { node.removeAttribute('aria-invalid'); });
        const errors = payload && payload.errors ? payload.errors : {};
        let hasFieldError = false;
        Object.keys(errors).forEach(function (name) {
            const messages = Array.isArray(errors[name]) ? errors[name] : [errors[name]];
            const message = messages.filter(Boolean).join(' ');
            if (!message) return;
            const control = Array.from(form.elements || []).find(function (element) { return element.name === name; });
            if (!control || name === '__all__') {
                return;
            }
            control.setAttribute('aria-invalid', 'true');
            const field = control.closest('.glass-form-field, .form-group, .mb-3') || control.parentElement;
            const error = document.createElement('div');
            error.className = 'glass-field-error ajax-field-error';
            error.setAttribute('role', 'alert');
            error.textContent = message;
            field.appendChild(error);
            hasFieldError = true;
        });
        const generalErrors = Object.keys(errors).filter(function (name) { return name === '__all__'; });
        if (payload.message || generalErrors.length) {
            const banner = document.createElement('div');
            banner.className = 'glass-modal-error-banner ajax-field-error';
            banner.setAttribute('role', 'alert');
            const details = generalErrors.flatMap(function (name) {
                const value = errors[name];
                return Array.isArray(value) ? value : [value];
            }).filter(Boolean);
            banner.textContent = details.length ? details.join(' ') : payload.message;
            form.insertBefore(banner, form.firstChild);
        } else if (!hasFieldError && payload.message) {
            showAjaxToast(payload.message, 'error');
        }
    }

    function submitGlassModalForm(form) {
        if (!form || !window.fetch || !window.FormData || !window.DOMParser) {
            return false;
        }
        if (form.classList.contains('is-submitting')) {
            return true;
        }
        const previousError = form.querySelector('.glass-submit-error');
        if (previousError) {
            previousError.remove();
        }
        const rawAction = form.getAttribute('action');
        const submitUrl = rawAction && rawAction.trim() ? rawAction : (activeGlassModalUrl || window.location.href);
        const isAuthForm = form.hasAttribute('data-glass-auth-form');
        const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
        const formData = new window.FormData(form);

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('is-ajax-loading');
            submitBtn.setAttribute('aria-busy', 'true');
        }
        form.classList.add('is-submitting');

        window.fetch(submitUrl, {
            method: (form.getAttribute('method') || 'POST').toUpperCase(),
            credentials: 'same-origin',
            body: formData,
            headers: {
                'X-Requested-With': 'Rupio-AJAX',
            },
        }).then(function (response) {
            return response.text().then(function (html) {
                const contentType = response.headers.get('content-type') || '';
                if (contentType.indexOf('application/json') !== -1) {
                    return {
                        json: JSON.parse(html),
                        ok: response.ok,
                        finalUrl: response.url || submitUrl,
                        redirected: Boolean(response.redirected),
                    };
                }
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return { html: html, ok: response.ok, finalUrl: response.url || submitUrl, redirected: Boolean(response.redirected) };
            });
        }).then(function (data) {
            if (data.json) {
                if (!data.ok || !data.json.success) {
                    showAjaxFormErrors(form, data.json);
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.classList.remove('is-ajax-loading');
                        submitBtn.removeAttribute('aria-busy');
                    }
                    form.classList.remove('is-submitting');
                    return;
                }
                const message = data.json.message || 'Changes saved successfully.';
                closeGlassModal({ restoreFocus: !isAuthForm });
                showAjaxToast(message, 'success');
                if (isAuthForm) {
                    const redirectUrl = data.json.redirect_url || data.finalUrl;
                    if (form.hasAttribute('data-immediate-redirect')) {
                        window.location.assign(redirectUrl);
                    } else {
                        window.setTimeout(function () { window.location.href = redirectUrl; }, glassModalMotionDelay());
                    }
                } else {
                    softNavigate(window.location.href, { force: true, preserveScroll: true });
                }
                return;
            }

            if (isAuthForm) {
                closeGlassModal({ restoreFocus: false });
                window.setTimeout(function () {
                    window.location.href = data.finalUrl;
                }, glassModalMotionDelay());
                return;
            }

            const parser = new window.DOMParser();
            const doc = parser.parseFromString(data.html, 'text/html');

            // URL-based modal forms (Add/Edit/Delete Transaction/Category/Budget, Change Password)
            if (activeGlassModalUrl) {
                const fragment = doc.querySelector('[data-glass-modal-fragment]');
                if (!data.redirected && fragment) {
                    renderGlassModalFragment(fragment, data.finalUrl);
                    glassModal.scrollTop = 0;
                    focusInitialModalControl();
                    return;
                }
                closeGlassModal({ restoreFocus: true });
                applyFetchedPageDocument(doc, data.finalUrl);
                return;
            }

            // Template-backed forms (Profile Edit / Preferences)
            if (!data.redirected && activeGlassModalTemplateId) {
                const nextTemplate = doc.getElementById(activeGlassModalTemplateId);
                if (nextTemplate && (nextTemplate.dataset.hasErrors === 'true' || nextTemplate.content.querySelector('.glass-field-error, .glass-modal-error-banner'))) {
                    glassModalBody.innerHTML = '';
                    glassModalBody.appendChild(nextTemplate.content.cloneNode(true));
                    initPageFeatures(glassModalBody);
                    glassModal.scrollTop = 0;
                    focusInitialModalControl();
                    return;
                }
            }

            closeGlassModal({ restoreFocus: true });
            applyFetchedPageDocument(doc, data.finalUrl);
        }).catch(function () {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.classList.remove('is-ajax-loading');
                submitBtn.removeAttribute('aria-busy');
            }
            form.classList.remove('is-submitting');
            const error = document.createElement('div');
            error.className = 'glass-modal-error-banner glass-submit-error';
            error.setAttribute('role', 'alert');
            error.textContent = 'Could not save right now. Please try again.';
            form.insertBefore(error, form.firstChild);
        });

        return true;
    }

    const transactionUndoDuration = 8000;

    function readCookie(name) {
        const prefix = name + '=';
        const cookie = document.cookie.split(';').map(function (part) { return part.trim(); }).find(function (part) {
            return part.indexOf(prefix) === 0;
        });
        return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : '';
    }

    function animateTransactionRowOut(row) {
        if (!row) return;
        row.style.height = row.getBoundingClientRect().height + 'px';
        row.style.overflow = 'hidden';
        window.requestAnimationFrame(function () {
            row.classList.add('is-deleting');
            row.style.height = '0px';
        });
        window.setTimeout(function () { row.remove(); }, 480);
    }

    function showTransactionUndoToast(transactionTitle, undoUrl, finalizeUrl, csrfToken) {
        let region = document.getElementById('rupioToastRegion');
        if (!region) {
            region = document.createElement('div');
            region.className = 'rupio-toast-region';
            region.id = 'rupioToastRegion';
            region.setAttribute('aria-label', 'Notifications');
            region.setAttribute('aria-live', 'polite');
            region.setAttribute('aria-relevant', 'additions');
            document.body.appendChild(region);
        }

        const toast = document.createElement('article');
        toast.className = 'rupio-toast rupio-toast--success rupio-undo-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-atomic', 'true');
        toast.innerHTML = '<span class="rupio-undo-toast-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7v5h-5"></path><path d="M19 12a7 7 0 1 1-2-5l3 5"></path></svg></span><div class="rupio-toast-copy"><strong class="rupio-toast-title">Transaction deleted</strong><p class="rupio-toast-message"></p></div><button type="button" class="rupio-toast-undo-button">Undo</button><span class="rupio-undo-toast-progress" aria-hidden="true"></span>';
        toast.querySelector('.rupio-toast-message').textContent = transactionTitle;
        const undoButton = toast.querySelector('.rupio-toast-undo-button');
        region.appendChild(toast);

        let completed = false;
        const finalizeTimer = window.setTimeout(function () {
            if (completed) return;
            completed = true;
            window.fetch(finalizeUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'X-CSRFToken': csrfToken || readCookie('csrftoken'),
                    'X-Requested-With': 'Rupio-Finalize-Transaction',
                },
            }).then(function (response) {
                if (response.ok) softNavigate(window.location.href, { force: true, preserveScroll: true });
            }).catch(function () {});
            toast.classList.add('is-leaving');
            window.setTimeout(function () { toast.remove(); }, 320);
        }, transactionUndoDuration);

        undoButton.addEventListener('click', function () {
            if (completed) return;
            undoButton.disabled = true;
            undoButton.setAttribute('aria-busy', 'true');
            window.fetch(undoUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'X-CSRFToken': csrfToken || readCookie('csrftoken'),
                    'X-Requested-With': 'Rupio-Undo-Transaction',
                },
            }).then(function (response) {
                if (!response.ok) throw new Error('Undo failed');
                completed = true;
                window.clearTimeout(finalizeTimer);
                toast.classList.add('is-leaving');
                softNavigate(window.location.href, { force: true, preserveScroll: true });
            }).catch(function () {
                undoButton.disabled = false;
                undoButton.removeAttribute('aria-busy');
                undoButton.textContent = 'Try again';
            });
        });

        window.requestAnimationFrame(function () { toast.classList.add('is-visible'); });
    }

    function deleteTransactionFromList(link) {
        const row = link.closest('.transaction-row');
        if (!row || link.dataset.deleting === 'true') return;
        link.dataset.deleting = 'true';
        const rowTitle = row.querySelector('.transaction-name')?.textContent.trim() || 'Transaction';
        closeRegisteredDropdowns();
        window.fetch(link.href, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'X-CSRFToken': link.dataset.csrfToken || readCookie('csrftoken'),
                'X-Requested-With': 'Rupio-Delete-Transaction',
            },
        }).then(function (response) {
            if (!response.ok) throw new Error('Delete failed');
            return response.json();
        }).then(function (result) {
            animateTransactionRowOut(row);
            showTransactionUndoToast(result.title || rowTitle, link.dataset.undoUrl, link.dataset.finalizeUrl, link.dataset.csrfToken);
        }).catch(function () {
            link.dataset.deleting = 'false';
            window.location.href = link.href;
        });
    }

    function setAjaxFormBusy(form, busy) {
        form.classList.toggle('is-ajax-loading', busy);
        form.setAttribute('aria-busy', busy ? 'true' : 'false');
        const submit = form.querySelector('button[type="submit"], input[type="submit"]');
        if (submit) {
            if (busy) {
                submit.dataset.ajaxWasDisabled = submit.disabled ? 'true' : 'false';
                submit.disabled = true;
                submit.classList.add('is-ajax-loading');
                submit.setAttribute('aria-busy', 'true');
            } else {
                submit.disabled = submit.dataset.ajaxWasDisabled === 'true';
                delete submit.dataset.ajaxWasDisabled;
                submit.classList.remove('is-ajax-loading');
                submit.removeAttribute('aria-busy');
            }
        }
    }

    function pageFormUrl(form) {
        const url = new URL(form.getAttribute('action') || window.location.href, window.location.origin);
        url.search = '';
        const values = new URLSearchParams(new window.FormData(form));
        values.forEach(function (value, key) { url.searchParams.append(key, value); });
        return url.toString();
    }

    function submitPageAjaxForm(form) {
        if (!form || !mainContent || !mainContent.contains(form) || form.dataset.ajaxSubmitting === 'true') return;
        const method = (form.getAttribute('method') || 'get').toUpperCase();
        const action = form.getAttribute('action') || window.location.href;
        const url = new URL(action, window.location.origin);
        if (url.origin !== window.location.origin) return;

        if (method === 'GET') {
            const filteredUrl = pageFormUrl(form);
            form.classList.add('is-ajax-loading');
            softNavigate(filteredUrl, { force: true, preserveScroll: true });
            return;
        }
        if (form.enctype === 'multipart/form-data' || method !== 'POST') return;

        form.dataset.ajaxSubmitting = 'true';
        setAjaxFormBusy(form, true);
        const csrfField = form.querySelector('[name="csrfmiddlewaretoken"]');
        const headers = { 'X-Requested-With': 'Rupio-Page-Form' };
        const csrfToken = csrfField ? csrfField.value : readCookie('csrftoken');
        if (csrfToken) headers['X-CSRFToken'] = csrfToken;

        window.fetch(url.toString(), {
            method: 'POST',
            credentials: 'same-origin',
            body: new window.FormData(form),
            headers: headers,
        }).then(function (response) {
            return response.text().then(function (body) {
                const contentType = response.headers.get('content-type') || '';
                if (contentType.indexOf('application/json') !== -1) {
                    return { json: JSON.parse(body), ok: response.ok, finalUrl: response.url || url.toString() };
                }
                return { html: body, ok: response.ok, finalUrl: response.url || url.toString() };
            });
        }).then(function (result) {
            if (result.json) {
                if (!result.ok || !result.json.success) {
                    showAjaxFormErrors(form, result.json);
                    return;
                }
                showAjaxToast(result.json.message || 'Changes saved successfully.', 'success');
                softNavigate(window.location.href, { force: true, preserveScroll: true });
                return;
            }
            if (!result.ok) throw new Error('Request failed');
            const parser = new window.DOMParser();
            const pageDocument = parser.parseFromString(result.html, 'text/html');
            if (!pageDocument.getElementById('mainContent')) {
                window.location.href = result.finalUrl;
                return;
            }
            applyFetchedPageDocument(pageDocument, result.finalUrl);
        }).catch(function () {
            showAjaxToast('Could not complete that request. Check your connection and try again.', 'error');
        }).finally(function () {
            if (form.isConnected) {
                form.dataset.ajaxSubmitting = 'false';
                setAjaxFormBusy(form, false);
            }
        });
    }

    function autoOpenGlassModalIfNeeded(root) {
        const container = root || document;
        const autoTemplate = container.querySelector('template[data-auto-open-modal="true"][id]');
        if (autoTemplate) {
            openGlassModalFromTemplate(autoTemplate.id);
        }
    }

    if (glassModalOverlay && glassModal) {
        glassModalOverlay.addEventListener('mousedown', function (event) {
            pointerDownOnGlassOverlay = event.target === glassModalOverlay;
        });

        glassModalOverlay.addEventListener('click', function (event) {
            if (pointerDownOnGlassOverlay && event.target === glassModalOverlay) {
                closeGlassModal();
            }
            pointerDownOnGlassOverlay = false;
        });

        if (glassModalClose) {
            glassModalClose.addEventListener('click', function () {
                closeGlassModal();
            });
        }

        glassModal.addEventListener('scroll', function () {
            closeRegisteredDropdowns();
        }, { passive: true });

        glassModal.addEventListener('keydown', function (event) {
            if (event.key !== 'Tab' || !isGlassModalOpen()) {
                return;
            }
            const focusables = getFocusableModalElements();
            if (!focusables.length) {
                event.preventDefault();
                glassModal.focus();
                return;
            }
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && (document.activeElement === first || !glassModal.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !glassModal.contains(document.activeElement))) {
                event.preventDefault();
                first.focus();
            }
        });

        if (glassModalBody) {
            glassModalBody.addEventListener('submit', function (event) {
                const form = event.target.closest('form[data-glass-modal-form], form[data-glass-auth-form]');
                if (!form) {
                    return;
                }
                event.preventDefault();
                submitGlassModalForm(form);
            });

            glassModalBody.addEventListener('change', function (event) {
                const form = event.target.closest('form[data-profile-preferences-form]');
                if (!form || form.classList.contains('is-submitting')) return;
                submitGlassModalForm(form);
            });
        }
    }

    function closeMobileFilters() {
        if (!document.body.classList.contains('rupio-mobile-filter-open')) return;
        document.querySelectorAll('[data-responsive-filter].is-filter-open').forEach(function (filterCard) {
            filterCard.classList.remove('is-filter-open');
            filterCard.querySelector('[data-responsive-filter-toggle]')?.setAttribute('aria-expanded', 'false');
        });
        document.body.classList.remove('rupio-mobile-filter-open');
    }

    document.addEventListener('click', function (event) {
        const mobileFilterToggle = event.target.closest('[data-responsive-filter-toggle]');
        if (mobileFilterToggle && window.matchMedia('(max-width: 767.98px)').matches) {
            const filterCard = mobileFilterToggle.closest('[data-responsive-filter]');
            if (filterCard) {
                const isOpen = filterCard.classList.toggle('is-filter-open');
                mobileFilterToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
                document.body.classList.toggle('rupio-mobile-filter-open', isOpen);
            }
            event.preventDefault();
            return;
        }
        if (!event.target.closest('[data-responsive-filter].is-filter-open, .transactions-date-range-panel, .transactions-filter-select-menu')) {
            closeMobileFilters();
        }

        const transactionDeleteLink = event.target.closest('.transaction-row .transaction-action-delete[data-undo-url]');
        if (transactionDeleteLink) {
            event.preventDefault();
            deleteTransactionFromList(transactionDeleteLink);
            return;
        }

        const cancelTrigger = event.target.closest('[data-glass-modal-cancel]');
        if (cancelTrigger && isGlassModalOpen() && glassModalOverlay && glassModalOverlay.contains(cancelTrigger)) {
            event.preventDefault();
            closeGlassModal();
            return;
        }

        const templateTrigger = event.target.closest('[data-glass-modal-template]');
        if (templateTrigger && glassModalOverlay) {
            event.preventDefault();
            const templateId = templateTrigger.getAttribute('data-glass-modal-template');
            if (templateId) {
                closeRegisteredDropdowns();
                setProfilePopoverOpen(false);
                openGlassModalFromTemplate(templateId, templateTrigger);
            }
            return;
        }

        const modalLink = event.target.closest('a[href]');
        if (modalLink && isGlassModalAnchor(modalLink, event)) {
            event.preventDefault();
            closeRegisteredDropdowns();
            setProfilePopoverOpen(false);
            openGlassModalFromUrl(modalLink.href, modalLink);
        }
    });

    function openSidebar() {
        if (sidebar) {
            sidebar.classList.add('open');
        }
        if (sidebarOverlay) {
            sidebarOverlay.classList.add('show');
        }
    }

    if (sidebar) {
        let savedCollapsed = false;
        try {
            savedCollapsed = window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
        } catch (e) {
            savedCollapsed = false;
        }
        if (savedCollapsed && isDesktopOrTablet()) {
            document.body.classList.add('sidebar-collapsed');
        }
        syncBrandAccessibility(document.body.classList.contains('sidebar-collapsed'));
        syncTooltips(document.body.classList.contains('sidebar-collapsed'));
    }

    if (sidebarToggle) {
        sidebarToggle.addEventListener('click', openSidebar);
    }
    if (sidebarClose) {
        sidebarClose.addEventListener('click', closeSidebar);
    }
    if (sidebarBrandLink) {
        sidebarBrandLink.addEventListener('click', function () {
            if (isDesktopOrTablet()) {
                setCollapsed(!document.body.classList.contains('sidebar-collapsed'));
            } else {
                closeSidebar();
            }
        });
    }
    if (sidebarOverlay) {
        sidebarOverlay.addEventListener('click', closeSidebar);
    }
    if (profileDock) {
        profileDock.addEventListener('click', function (event) {
            if (!event.target.closest('button, a, form, .profile-dock-popover')) {
                toggleProfilePopover();
            }
            if (event.target.closest('.profile-dock-signout, a.profile-dock-menu-item')) {
                setProfilePopoverOpen(false);
            }
        });
        document.addEventListener('click', function (event) {
            if (!profileDock.contains(event.target)) {
                setCurrencyOptionsOpen(false);
                setProfilePopoverOpen(false);
            } else if (!profileCurrencyControl || !profileCurrencyControl.contains(event.target)) {
                setCurrencyOptionsOpen(false);
            }
        });
    }
    if (sidebarNavList) {
        sidebarNavList.addEventListener('click', function (event) {
            const link = event.target.closest('.nav-link');
            if (!link) {
                return;
            }
            if (shouldSoftNavigate(link, event)) {
                event.preventDefault();
                softNavigate(link.href, { sourceNavLink: link });
            } else if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                triggerLinkTransition(link);
            }
            if (!isDesktopOrTablet()) {
                closeSidebar();
            }
        });
    }

    if (mobileBottomNav) {
        mobileBottomNav.addEventListener('click', function (event) {
            const link = event.target.closest('.mobile-bottom-nav-link');
            if (!link || !shouldSoftNavigate(link, event)) return;
            event.preventDefault();
            softNavigate(link.href, { sourceNavLink: link, mobileNavLink: link });
        });
        syncMobileNavigation(document, window.location.href, false);
    }

    if (mainContent) {
        mainContent.addEventListener('animationend', function (event) {
            if (event.target === mainContent && event.animationName === 'rupioPageEnter') {
                mainContent.classList.remove('is-page-entering');
            }
        });

        mainContent.addEventListener('click', function (event) {
            const link = event.target.closest('a[href]');
            if (link && link.closest('.transaction-row') && link.classList.contains('transaction-action-delete')) {
                return;
            }
            if (link && isGlassModalAnchor(link, event)) {
                return;
            }
            if (shouldSoftNavigate(link, event)) {
                event.preventDefault();
                softNavigate(link.href);
            }
        });

        let liveFilterTimer = null;
        mainContent.addEventListener('submit', function (event) {
            const form = event.target.closest('form');
            if (!form || form.matches('[data-native-submit], .glass-modal-form, .glass-auth-form') || form.closest('.glass-modal-standalone')) {
                return;
            }
            event.preventDefault();
            submitPageAjaxForm(form);
        });

        mainContent.addEventListener('input', function (event) {
            const input = event.target.closest('form[data-ajax-filter] input[type="search"]');
            if (!input) return;
            const form = input.form;
            window.clearTimeout(liveFilterTimer);
            if (activeNavController) {
                if (activeNavSkeletonTimer !== null) window.clearTimeout(activeNavSkeletonTimer);
                activeNavSkeletonTimer = null;
                activeNavController.abort();
                activeNavController = null;
                activeNavTarget = null;
                syncMobileNavigation(document, window.location.href, true);
            }
            form.classList.add('is-filtering');
            liveFilterTimer = window.setTimeout(function () {
                form.classList.remove('is-filtering');
                submitPageAjaxForm(form);
            }, 320);
        });

        mainContent.addEventListener('change', function (event) {
            const control = event.target;
            const form = control && control.closest('form[data-ajax-filter]');
            if (!form || !control.matches('input[type="hidden"], select')) return;
            window.clearTimeout(liveFilterTimer);
            form.classList.remove('is-filtering');
            submitPageAjaxForm(form);
        });
    }

    window.addEventListener('popstate', function () {
        if (isGlassModalOpen()) {
            closeGlassModal({ immediate: true, restoreFocus: false });
        }
        if (mainContent) {
            softNavigate(window.location.href, { isPopState: true });
        }
    });

    window.addEventListener('resize', function () {
        const isCollapsed = document.body.classList.contains('sidebar-collapsed');
        syncBrandAccessibility(isCollapsed);
        syncTooltips(isCollapsed);
        updateActivePill(false);
    });

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            if (document.body.classList.contains('rupio-mobile-filter-open')) {
                closeMobileFilters();
                return;
            }
            const openNotification = document.querySelector('[data-notification-bell].is-open');
            if (openNotification) {
                event.preventDefault();
                setNotificationOpen(openNotification, false);
                openNotification.querySelector('[data-notification-trigger]')?.focus();
                return;
            }
            if (isGlassModalOpen()) {
                event.preventDefault();
                closeGlassModal();
            } else if (profileCurrencyOptions && profileCurrencyOptions.classList.contains('is-open')) {
                setCurrencyOptionsOpen(false);
            } else if (profileDockPopover && profileDockPopover.classList.contains('is-open')) {
                setProfilePopoverOpen(false);
            } else {
                closeSidebar();
            }
        }
    });

    initPageFeatures(document);
    initToastNotifications(document);
    autoOpenGlassModalIfNeeded(document);
    window.requestAnimationFrame(function () {
        document.body.classList.add('rupio-ready');
    });
});
