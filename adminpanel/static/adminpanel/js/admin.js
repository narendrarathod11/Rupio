(function () {
  'use strict';
  const shell = document.querySelector('.admin-shell');
  const userFormHost=document.getElementById('adminUserFormHost');
  let defaultUserFormMarkup=userFormHost?.innerHTML||'';
  let initialEditFormMarkup='';
  let userFormCloseTimer=0;
  const hideUserForm=()=>{if(!userFormHost)return;const overlay=userFormHost.querySelector('.admin-user-form-overlay:not([hidden])');if(!overlay){userFormHost.innerHTML=defaultUserFormMarkup;return;}overlay.classList.add('is-closing');window.clearTimeout(userFormCloseTimer);userFormCloseTimer=window.setTimeout(()=>{userFormHost.innerHTML=defaultUserFormMarkup;const idleOverlay=userFormHost.querySelector('.admin-user-form-overlay');if(idleOverlay)idleOverlay.hidden=true;},190);};
  const focusUserForm=()=>requestAnimationFrame(()=>userFormHost?.querySelector('.admin-user-form-overlay:not([hidden]) input:not([type="hidden"]):not([type="checkbox"])')?.focus());
  const initUserFormControls=overlay=>{
    if(!overlay)return;
    const password=overlay.querySelector('[name="password1"]'),meter=overlay.querySelector('.admin-user-password-meter');
    if(password&&meter){const updateMeter=()=>{const value=password.value;let score=0;if(value.length>=8)score++;if(value.length>=12)score++;if(/[a-z]/.test(value)&&/[A-Z]/.test(value))score++;if(/\d/.test(value)&&/[^A-Za-z0-9]/.test(value))score++;meter.querySelectorAll('i').forEach((segment,index)=>segment.classList.toggle('is-active',index<score));};password.addEventListener('input',updateMeter);updateMeter();}
    overlay.querySelectorAll('.admin-user-password-toggle').forEach(button=>button.addEventListener('click',()=>{const input=overlay.querySelector(`[id="${button.dataset.passwordTarget}"]`);if(!input)return;const reveal=input.type==='password';input.type=reveal?'text':'password';button.setAttribute('aria-label',reveal?'Hide password':'Show password');button.classList.toggle('is-visible',reveal);button.querySelector('svg')?.classList.toggle('is-visible',reveal);}));
  };
  const showUserForm=()=>{const overlay=userFormHost?.querySelector('.admin-user-form-overlay');if(overlay){window.clearTimeout(userFormCloseTimer);overlay.classList.remove('is-closing');overlay.hidden=false;initUserFormControls(overlay);focusUserForm();}};
  if(userFormHost){const initialOverlay=userFormHost.querySelector('.admin-user-form-overlay');if(initialOverlay){initialOverlay.hidden=true;if(initialOverlay.dataset.userFormMode==='edit'){initialEditFormMarkup=userFormHost.innerHTML;defaultUserFormMarkup='';}else defaultUserFormMarkup=userFormHost.innerHTML;}}
  const showAdminToast=message=>{let stack=document.querySelector('.toast-stack');if(!stack){stack=document.createElement('div');stack.className='toast-stack';document.body.append(stack);}const toast=document.createElement('div');toast.className='admin-toast';toast.textContent=message;stack.append(toast);window.setTimeout(()=>toast.remove(),3200);};
  const refreshUserList=async()=>{
    const selectors=['.users-stats','.users-list-panel'];
    const originals=selectors.map(selector=>({selector,node:document.querySelector(selector)}));
    const skeletonTemplate=document.querySelector('[data-admin-page-skeleton="users"]');
    const skeletonContent=skeletonTemplate?.content.cloneNode(true);
    if(skeletonContent){
      originals.forEach(entry=>{const current=entry.node,next=skeletonContent.querySelector(entry.selector);if(current&&next)current.replaceWith(next);});
    }
    const restore=()=>originals.forEach(entry=>{const current=document.querySelector(entry.selector);if(entry.node&&current&&current!==entry.node)current.replaceWith(entry.node);});
    try{
      const response=await fetch(window.location.href,{headers:{'X-Requested-With':'XMLHttpRequest','Accept':'text/html'}});
      if(!response.ok)throw new Error('Could not refresh the user list.');
      const markup=await response.text(),documentCopy=new DOMParser().parseFromString(markup,'text/html');
      const replacements=selectors.map(selector=>documentCopy.querySelector(selector));
      if(replacements.some(node=>!node))throw new Error('Unexpected user list response.');
      selectors.forEach((selector,index)=>{const current=document.querySelector(selector);if(current)current.replaceWith(replacements[index]);});
      return true;
    }catch(error){restore();return false;}
  };
  if(userFormHost){
    document.addEventListener('click',async event=>{
      const addLink=event.target.closest('.users-add-user');
      if(addLink){event.preventDefault();if(defaultUserFormMarkup){showUserForm();return;}const previousMarkup=userFormHost.innerHTML;const loadingTemplate=document.getElementById('adminUserEditSkeleton');if(loadingTemplate){userFormHost.replaceChildren(loadingTemplate.content.cloneNode(true));userFormHost.querySelector('[role="dialog"]')?.setAttribute('aria-label','Add user form loading');}try{const response=await fetch(addLink.href,{headers:{'X-Requested-With':'XMLHttpRequest','Accept':'text/html'}});const markup=await response.text(),documentCopy=new DOMParser().parseFromString(markup,'text/html'),loadedHost=documentCopy.getElementById('adminUserFormHost');if(!response.ok||!loadedHost)throw new Error('Could not open the add user form.');userFormHost.innerHTML=loadedHost.innerHTML;showUserForm();}catch(error){userFormHost.innerHTML=previousMarkup;showAdminToast(error.message||'Could not open the add user form.');}return;}
      const closeLink=event.target.closest('[data-user-form-close]');
      if(closeLink&&userFormHost.contains(closeLink)){event.preventDefault();hideUserForm();return;}
      const editLink=event.target.closest('a.user-action-edit');
      if(editLink){event.preventDefault();editLink.classList.add('is-loading');const previousMarkup=userFormHost.innerHTML;const loadingTemplate=document.getElementById('adminUserEditSkeleton');if(loadingTemplate)userFormHost.replaceChildren(loadingTemplate.content.cloneNode(true));try{const response=await fetch(editLink.href,{headers:{'X-Requested-With':'XMLHttpRequest','Accept':'application/json'}});const data=await response.json();if(!response.ok||!data.success)throw new Error(data.message||'Could not open the edit form.');userFormHost.innerHTML=data.html;showUserForm();}catch(error){userFormHost.innerHTML=previousMarkup;showAdminToast(error.message||'Could not open the edit form.');}finally{editLink.classList.remove('is-loading');}}
    });
    userFormHost.addEventListener('click',event=>{if(event.target.classList.contains('admin-user-form-overlay'))hideUserForm();});
    userFormHost.addEventListener('submit',async event=>{
      const form=event.target.closest('.admin-user-form');if(!form)return;event.preventDefault();
      const submit=form.querySelector('button[type="submit"]');if(submit){submit.disabled=true;submit.classList.add('is-loading');}
      try{const response=await fetch(form.action,{method:'POST',body:new FormData(form),headers:{'X-Requested-With':'XMLHttpRequest','Accept':'application/json'}});const data=await response.json();if(!response.ok||!data.success){if(data.html){userFormHost.innerHTML=data.html;showUserForm();return;}throw new Error(data.message||'Could not save this account.');}hideUserForm();const refreshed=await refreshUserList();showAdminToast(refreshed?(data.message||'Account saved.'):'Account saved, but the user list could not refresh.');}
      catch(error){showAdminToast(error.message||'Could not save this account.');}
      finally{const activeSubmit=userFormHost.querySelector('.admin-user-form button[type="submit"]');if(activeSubmit){activeSubmit.disabled=false;activeSubmit.classList.remove('is-loading');}}
    });
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&userFormHost.querySelector('.admin-user-form-overlay:not([hidden])'))hideUserForm();});
    if(initialEditFormMarkup){userFormHost.innerHTML=initialEditFormMarkup;showUserForm();}
    if(new URLSearchParams(window.location.search).get('add')==='1')showUserForm();
  }
  const readCookie = (name) => document.cookie.split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1) || '';
  const csrf = () => decodeURIComponent(readCookie('csrftoken'));
  const postAction = (url, action) => fetch(url, {method: 'POST', credentials: 'same-origin', headers: {'X-CSRFToken': csrf(), 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({action})}).then(async response => {const data = await response.json(); if (!response.ok || !data.success) throw new Error(data.message || 'Action failed.'); return data;});

  function initAdminNavMotion() {
    const nav = document.querySelector('.admin-nav');
    const active = nav?.querySelector('a.active');
    if (!nav || !active) return;
    let pill = nav.querySelector('.admin-nav-active-glass');
    if (!pill) {
      pill = document.createElement('span');
      pill.className = 'admin-nav-active-glass';
      pill.setAttribute('aria-hidden', 'true');
      nav.prepend(pill);
    }
    const target = active.offsetTop;
    let from = null, timestamp = 0;
    try {
      const previous = JSON.parse(sessionStorage.getItem('rupio_admin_nav_motion') || 'null');
      if (previous && typeof previous.top === 'number' && Date.now() - previous.time < 700) {
        from = previous.top;
        timestamp = previous.time;
      }
      sessionStorage.removeItem('rupio_admin_nav_motion');
    } catch (_) {}
    if (from !== null && from !== target) {
      pill.style.transition = 'none';
      pill.style.top = `${from}px`;
      pill.offsetHeight;
      requestAnimationFrame(() => {
        pill.style.transition = '';
        pill.style.top = `${target}px`;
      });
    } else {
      pill.style.transition = 'none';
      pill.style.top = `${target}px`;
      pill.offsetHeight;
      requestAnimationFrame(() => { pill.style.transition = ''; });
    }
    nav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
      const currentTop = active.offsetTop;
      try { sessionStorage.setItem('rupio_admin_nav_motion', JSON.stringify({top: currentTop, time: Date.now()})); } catch (_) {}
    }));
  }
  initAdminNavMotion();

  function initCategoryFormControls() {
    const form = document.querySelector('.category-form');
    if (!form) return;

    const select = form.querySelector('[data-category-type-select]');
    const typeInput = select?.querySelector('[data-category-type-value]');
    const trigger = select?.querySelector('.transactions-filter-select-trigger');
    const valueLabel = select?.querySelector('.transactions-filter-select-value');
    const menu = select?.querySelector('.transactions-filter-select-menu');
    const options = menu ? Array.from(menu.querySelectorAll('.transactions-filter-select-option')) : [];

    function closeSelect(restoreFocus) {
      if (!select || !trigger || !menu) return;
      select.classList.remove('is-open');
      menu.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      menu.setAttribute('aria-hidden', 'true');
      menu.setAttribute('inert', '');
      if (restoreFocus) trigger.focus();
    }

    function openSelect() {
      if (!select || !trigger || !menu) return;
      select.classList.add('is-open');
      menu.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.setAttribute('aria-hidden', 'false');
      menu.removeAttribute('inert');
    }

    if (select && typeInput && trigger && valueLabel && menu) {
      const selected = options.find(option => option.dataset.value === typeInput.value) || options[0];
      if (selected) {
        typeInput.value = selected.dataset.value;
        valueLabel.textContent = selected.textContent.trim();
        options.forEach(option => option.setAttribute('aria-selected', String(option === selected)));
      }

      trigger.addEventListener('click', () => {
        if (select.classList.contains('is-open')) closeSelect(false);
        else openSelect();
      });
      trigger.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        openSelect();
        const current = options.findIndex(option => option.dataset.value === typeInput.value);
        options[Math.max(0, current)]?.focus();
      });
      menu.addEventListener('click', event => {
        const option = event.target.closest('.transactions-filter-select-option');
        if (!option || !menu.contains(option)) return;
        typeInput.value = option.dataset.value;
        valueLabel.textContent = option.textContent.trim();
        options.forEach(item => item.setAttribute('aria-selected', String(item === option)));
        typeInput.dispatchEvent(new Event('change', { bubbles: true }));
        closeSelect(true);
      });
      menu.addEventListener('keydown', event => {
        const current = options.indexOf(event.target.closest('.transactions-filter-select-option'));
        let next = current;
        if (event.key === 'ArrowDown') next = (current + 1) % options.length;
        else if (event.key === 'ArrowUp') next = (current - 1 + options.length) % options.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = options.length - 1;
        else if (event.key === 'Escape') { event.preventDefault(); closeSelect(true); return; }
        else if (event.key === 'Tab') { closeSelect(false); return; }
        else return;
        event.preventDefault();
        options[next]?.focus();
      });
      document.addEventListener('pointerdown', event => {
        if (select.classList.contains('is-open') && !select.contains(event.target)) closeSelect(false);
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && select.classList.contains('is-open')) closeSelect(true);
      });
    }

    const nameInput = form.querySelector('[name="name"]');
    const iconInput = form.querySelector('[name="icon"]');
    const iconField = form.querySelector('[data-category-icon-field]');
    const iconPreview = iconField?.querySelector('[data-category-icon-preview]');
    const dataElement = document.getElementById('categoryIconData');
    if (!nameInput || !iconInput || !dataElement) return;

    let iconData;
    try { iconData = JSON.parse(dataElement.textContent); } catch (_) { return; }
    let iconUpdateTimer = 0;
    function suggestedIcon(name, categoryType) {
      const normalized = (name || '').trim().toLowerCase();
      if (!normalized) return 'bi-tag';
      for (const rule of iconData.rules || []) {
        if (rule.keywords.some(keyword => normalized.includes(keyword))) return rule.icons[0];
      }
      const fallbacks = iconData.fallbacks || ['bi-tag'];
      let index = 0;
      for (const character of `${categoryType}:${normalized}`) {
        index = (index * 31 + character.codePointAt(0)) % fallbacks.length;
      }
      return fallbacks[index];
    }
    function updateSuggestedIcon(animate) {
      const nextIcon = suggestedIcon(nameInput.value, typeInput?.value || 'expense');
      if (iconPreview) iconPreview.className = `bi ${nextIcon}`;
      if (iconInput.value === nextIcon) return;
      iconInput.value = nextIcon;
      if (!animate || !iconField) return;
      iconField.classList.remove('is-icon-updating');
      void iconField.offsetWidth;
      iconField.classList.add('is-icon-updating');
      window.clearTimeout(iconUpdateTimer);
      iconUpdateTimer = window.setTimeout(() => iconField.classList.remove('is-icon-updating'), 240);
    }
    nameInput.addEventListener('input', () => updateSuggestedIcon(true));
    typeInput?.addEventListener('change', () => updateSuggestedIcon(true));
    updateSuggestedIcon(false);
  }
  initCategoryFormControls();

  document.getElementById('mobileMenu')?.addEventListener('click', () => shell.classList.add('drawer-open'));
  document.getElementById('drawerScrim')?.addEventListener('click', () => shell.classList.remove('drawer-open'));
  document.getElementById('identityMenu')?.addEventListener('click', () => document.getElementById('identityDropdown')?.classList.toggle('open'));
  document.addEventListener('click', e => {if (!e.target.closest('.admin-identity')) document.getElementById('identityDropdown')?.classList.remove('open');});
  const signoutOverlay = document.getElementById('adminSignoutOverlay');
  let signoutTrigger = null;
  let signoutCloseTimer;
  const closeSignoutDialog = () => {
    if (!signoutOverlay || signoutOverlay.hidden) return;
    signoutOverlay.classList.remove('is-open');
    signoutOverlay.setAttribute('aria-hidden', 'true');
    window.clearTimeout(signoutCloseTimer);
    signoutCloseTimer = window.setTimeout(() => {
      signoutOverlay.hidden = true;
      signoutTrigger?.focus();
    }, 180);
  };
  document.querySelector('[data-admin-signout-open]')?.addEventListener('click', e => {
    if (!signoutOverlay) return;
    window.clearTimeout(signoutCloseTimer);
    signoutTrigger = e.currentTarget;
    signoutOverlay.hidden = false;
    signoutOverlay.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => signoutOverlay.classList.add('is-open'));
    signoutOverlay.querySelector('[data-admin-signout-close]')?.focus();
  });
  signoutOverlay?.querySelector('[data-admin-signout-close]')?.addEventListener('click', closeSignoutDialog);
  signoutOverlay?.addEventListener('click', e => {if (e.target === signoutOverlay) closeSignoutDialog();});
  signoutOverlay?.addEventListener('keydown', e => {
    if (e.key === 'Escape') {e.preventDefault(); closeSignoutDialog(); return;}
    if (e.key !== 'Tab') return;
    const focusable = [...signoutOverlay.querySelectorAll('button:not([disabled])')];
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {e.preventDefault(); last.focus();}
    else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first.focus();}
  });
  const adminConfirmOverlay=document.getElementById('adminConfirmOverlay');
  const adminConfirmDialog=adminConfirmOverlay?.querySelector('.admin-confirm-dialog');
  let adminConfirmResolve=null,adminConfirmTrigger=null,adminConfirmTimer=0;
  function confirmAdminAction(button){
    if(!adminConfirmOverlay)return Promise.resolve(false);
    return new Promise(resolve=>{
      adminConfirmResolve=resolve;adminConfirmTrigger=button;
      const message=button.dataset.confirm||'Are you sure you want to continue?';
      const deleting=button.dataset.userAction==='delete'||button.dataset.categoryAction==='delete';
      const saving=/^save\b/i.test(message);
      adminConfirmOverlay.querySelector('#adminConfirmTitle').textContent=deleting?'Confirm deletion':saving?'Save these changes?':'Confirm action';
      adminConfirmOverlay.querySelector('#adminConfirmCopy').textContent=message;
      const accept=adminConfirmOverlay.querySelector('[data-admin-confirm-accept]');
      accept.textContent=deleting?'Delete':saving?'Save':'Continue';
      accept.classList.toggle('is-danger',deleting);
      window.clearTimeout(adminConfirmTimer);
      adminConfirmOverlay.hidden=false;adminConfirmOverlay.setAttribute('aria-hidden','false');
      requestAnimationFrame(()=>{adminConfirmOverlay.classList.add('is-open');adminConfirmOverlay.querySelector('[data-admin-confirm-cancel]')?.focus();});
    });
  }
  function finishAdminConfirm(accepted){
    if(!adminConfirmOverlay||!adminConfirmResolve)return;
    const resolve=adminConfirmResolve,trigger=adminConfirmTrigger;adminConfirmResolve=null;adminConfirmTrigger=null;
    adminConfirmOverlay.classList.remove('is-open');adminConfirmOverlay.setAttribute('aria-hidden','true');
    window.clearTimeout(adminConfirmTimer);adminConfirmTimer=window.setTimeout(()=>{adminConfirmOverlay.hidden=true;},180);
    resolve(accepted);if(!accepted)trigger?.focus();
  }
  adminConfirmOverlay?.querySelector('[data-admin-confirm-cancel]')?.addEventListener('click',()=>finishAdminConfirm(false));
  adminConfirmOverlay?.querySelector('[data-admin-confirm-accept]')?.addEventListener('click',()=>finishAdminConfirm(true));
  adminConfirmOverlay?.addEventListener('click',event=>{if(event.target===adminConfirmOverlay)finishAdminConfirm(false);});
  adminConfirmOverlay?.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();finishAdminConfirm(false);return;}
    if(event.key!=='Tab')return;
    const focusable=[...adminConfirmDialog.querySelectorAll('button:not([disabled])')],first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });
  document.addEventListener('keydown', e => {if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {e.preventDefault(); document.getElementById('globalSearch')?.focus();} if (e.key === 'Escape') {shell?.classList.remove('drawer-open'); document.getElementById('searchResults')?.classList.remove('open');}});

  const search = document.getElementById('globalSearch');
  const resultBox = document.getElementById('searchResults');
  let searchTimer, searchRequestId = 0;
  const showSearchSkeleton = () => {
    if (!resultBox) return;
    resultBox.replaceChildren();
    for (let index = 0; index < 3; index += 1) {
      const row = document.createElement('div');
      row.className = 'search-result search-result-skeleton';
      row.setAttribute('aria-hidden', 'true');
      const avatar = document.createElement('span'); avatar.className = 'admin-skeleton admin-skeleton-circle';
      const copy = document.createElement('span'); copy.className = 'search-skeleton-copy';
      const title = document.createElement('i'); title.className = 'admin-skeleton search-skeleton-title';
      const detail = document.createElement('i'); detail.className = 'admin-skeleton search-skeleton-detail';
      copy.append(title, detail);
      const kind = document.createElement('span'); kind.className = 'admin-skeleton search-skeleton-kind';
      row.append(avatar, copy, kind); resultBox.append(row);
    }
    resultBox.classList.add('open', 'is-loading');
    resultBox.setAttribute('aria-busy', 'true');
  };
  search?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const requestId = ++searchRequestId;
    const q = search.value.trim();
    if (q.length < 2) {resultBox.classList.remove('open', 'is-loading'); resultBox.removeAttribute('aria-busy'); resultBox.replaceChildren(); return;}
    searchTimer = setTimeout(async () => {
      showSearchSkeleton();
      try {
        const response = await fetch(window.adminSearchUrl + '?q=' + encodeURIComponent(q), {credentials: 'same-origin'});
        if (!response.ok) throw new Error('Search failed');
        const data = await response.json();
        if (requestId !== searchRequestId) return;
        resultBox.replaceChildren();
        if (!data.results.length) {const empty = document.createElement('div'); empty.className = 'search-result'; empty.textContent = 'No matching results'; resultBox.append(empty);}
        data.results.forEach(item => {const link = document.createElement('a'); link.className = 'search-result'; link.href = item.url; const label = document.createElement('span'); label.textContent = item.label; const detail = document.createElement('small'); detail.textContent = item.detail; label.append(detail); const kind = document.createElement('span'); kind.className = 'search-kind'; kind.textContent = item.kind; link.append(label, kind); resultBox.append(link);});
        resultBox.classList.remove('is-loading'); resultBox.removeAttribute('aria-busy'); resultBox.classList.add('open');
      } catch (_) {
        if (requestId !== searchRequestId) return;
          resultBox.replaceChildren(); const error = document.createElement('div'); error.className = 'search-result search-result-error'; error.setAttribute('role', 'status'); const message = document.createElement('span'); message.textContent = 'Search results could not load.'; const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'search-result-retry'; retry.textContent = 'Retry'; retry.addEventListener('click', () => search.dispatchEvent(new Event('input', {bubbles: true}))); error.append(message, retry); resultBox.append(error);
        resultBox.classList.remove('is-loading'); resultBox.removeAttribute('aria-busy'); resultBox.classList.add('open');
      }
    }, 180);
  });
  document.addEventListener('click', e => {if (!e.target.closest('.global-search')) resultBox?.classList.remove('open');});

  document.addEventListener('click', async e => {
    const userButton = e.target.closest('[data-user-action]');
    const categoryButton = e.target.closest('[data-category-action]');
    const button = userButton || categoryButton;
    if (!button) return;
    if (button.dataset.confirm && !(await confirmAdminAction(button))) return;
    button.disabled = true;
    try {
      const data = await postAction(button.dataset.url, userButton ? button.dataset.userAction : button.dataset.categoryAction);
      if (button.dataset.userAction === 'delete' || button.dataset.categoryAction === 'delete') {
        const row=button.closest('tr,[data-category-row]');row?.classList.add('is-deleting');
        window.setTimeout(()=>{if(data.redirect_url)window.location.href=data.redirect_url;else row?.remove();},280);
        return;
      }
      if (userButton && data.active !== undefined) {
        const row=button.closest('tr'),pill=row?.querySelector('.pill');
        if(pill){pill.className='pill '+(data.active?'active':'inactive');pill.textContent=data.active?'Active':'Inactive';pill.classList.remove('is-changing');void pill.offsetWidth;pill.classList.add('is-changing');}
        const nextAction=data.active?'deactivate':'activate';
        const actionName=data.active?'Deactivate':'Activate';
        const username=row?.querySelector('.user-cell strong')?.textContent.trim()||'';
        button.dataset.userAction=nextAction;
        button.dataset.tooltip=actionName;
        button.setAttribute('aria-label',`${actionName} ${username}`.trim());
        button.classList.add('is-changing');window.setTimeout(()=>button.classList.remove('is-changing'),320);
        return;
      }
      if (data.redirect_url) {window.location.href = data.redirect_url; return;}
      if (button.dataset.userAction) {window.location.reload(); return;}
      if (data.active !== undefined) {
        const row = button.closest('tr,[data-category-row]');
        const pill = row?.querySelector('.pill');
        if (pill) {pill.className = 'pill ' + (data.active ? 'active' : 'inactive'); pill.textContent = data.active ? 'Active' : 'Inactive';}
        if (button.matches('.category-toggle')) {
          button.classList.toggle('is-active', data.active);
          button.setAttribute('aria-checked', String(data.active));
          button.setAttribute('aria-label', `Toggle ${row?.querySelector('.category-row-title')?.textContent.trim() || 'category'} status`);
        } else {
          button.textContent = data.active ? 'Deactivate' : 'Activate';
          button.dataset.categoryAction = 'toggle';
        }
      }
    } catch (error) {window.alert(error.message);} finally {button.disabled = false;}
  });
  document.addEventListener('click', e => {const btn = e.target.closest('[data-confirm]'); if (btn && !btn.matches('[data-user-action],[data-category-action]') && !window.confirm(btn.dataset.confirm)) e.preventDefault();});

  let activeAdminPageController = null;
  let activeAdminPageSkeletonTimer = null;
  async function loadAdminPage(url, push) {
    const content = document.querySelector('.admin-content');
    if (!content) return;
    if (activeAdminPageSkeletonTimer !== null) window.clearTimeout(activeAdminPageSkeletonTimer);
    if (activeAdminPageController) activeAdminPageController.abort();
    const controller = new AbortController();
    activeAdminPageController = controller;
    const adminMain = document.querySelector('.admin-main');
    const pageKey = ['overview', 'users', 'transactions', 'categories', 'logs'].find(key => adminMain?.classList.contains(`${key}-main`));
    const skeletonTemplate = pageKey ? document.querySelector(`[data-admin-page-skeleton="${pageKey}"]`) : null;
    let skeletonShown = false;
    activeAdminPageSkeletonTimer = skeletonTemplate ? window.setTimeout(() => {
      if (activeAdminPageController !== controller) return;
      skeletonShown = true;
      content.replaceChildren(skeletonTemplate.content.cloneNode(true));
      activeAdminPageSkeletonTimer = null;
    }, 150) : null;
    content.classList.add('is-loading');
    content.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch(url, {credentials: 'same-origin', signal: controller.signal, headers: {'X-Requested-With': 'XMLHttpRequest'}});
      if (!response.ok) throw new Error('Could not load these results.');
      const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
      const nextContent = parsed.querySelector('.admin-content');
      if (!nextContent) {
        if (activeAdminPageSkeletonTimer !== null) window.clearTimeout(activeAdminPageSkeletonTimer);
        activeAdminPageController = null;
        activeAdminPageSkeletonTimer = null;
        window.location.assign(response.url || url);
        return;
      }
      if (activeAdminPageController !== controller) return;
      if (activeAdminPageSkeletonTimer !== null) window.clearTimeout(activeAdminPageSkeletonTimer);
      activeAdminPageSkeletonTimer = null;
      content.innerHTML = nextContent.innerHTML;
      content.classList.remove('is-loading');
      content.removeAttribute('aria-busy');
      initOverviewControls(content);
      initAdminFilterControls(content);
      drawLineChart(readJson('financeData'));
      drawGrowth(readJson('registrationData'));
      if (push) history.pushState({}, '', url);
      activeAdminPageController = null;
    } catch (error) {
      if (activeAdminPageController !== controller || error.name === 'AbortError') return;
      if (activeAdminPageSkeletonTimer !== null) window.clearTimeout(activeAdminPageSkeletonTimer);
      activeAdminPageSkeletonTimer = null;
      activeAdminPageController = null;
      content.classList.remove('is-loading');
      content.setAttribute('aria-busy', 'false');
      const skeletonContent = content.querySelector('[data-admin-skeleton-content]');
      const errorPanel = content.querySelector('[data-admin-load-error]');
      if (skeletonShown && skeletonContent && errorPanel) {
        skeletonContent.hidden = true;
        errorPanel.hidden = false;
        const retry = errorPanel.querySelector('[data-admin-load-retry]');
        if (retry) retry.dataset.adminRetryUrl = url;
      } else {
        showAdminToast(error.message || 'Could not load these results.');
      }
    }
  }
  document.addEventListener('submit', e => {
    const form = e.target.closest('form.filter-bar, form.analytics-filter, form.logs-filter');
    if (!form) return;
    e.preventDefault();
    const url = new URL(form.action || window.location.href, window.location.origin);
    url.search = new URLSearchParams(new FormData(form)).toString();
    loadAdminPage(url.toString(), true);
  });
  document.addEventListener('click', e => {
    const retry = e.target.closest('[data-admin-load-retry]');
    if (retry) {e.preventDefault(); loadAdminPage(retry.dataset.adminRetryUrl || window.location.href, false); return;}
    const link = e.target.closest('.pagination-links a, .logs-pagination-links a');
    if (!link) return;
    e.preventDefault(); loadAdminPage(link.href, true);
  });
  window.addEventListener('popstate', () => loadAdminPage(window.location.href, false));

  function readJson(id) {try {return JSON.parse(document.getElementById(id)?.textContent || '[]');} catch (_) {return [];}}
  let overviewControlGlobalsBound = false;
  function initOverviewControls(root) {
    const container = root || document;
    container.querySelectorAll('.analytics-filter').forEach(form => {
      if (form.dataset.controlsReady === '1') return;
      form.dataset.controlsReady = '1';
      const period = form.querySelector('[data-admin-period-select]');
      const datePicker = form.querySelector('[data-admin-date-picker]');
      const closePicker = picker => {
        if (!picker) return;
        picker.classList.remove('is-open');
        const trigger = picker.querySelector('button[aria-expanded]');
        trigger?.setAttribute('aria-expanded', 'false');
        picker.querySelector('[role="listbox"],.analytics-calendar')?.setAttribute('aria-hidden', 'true');
        picker.querySelector('[role="listbox"],.analytics-calendar')?.setAttribute('inert', '');
      };
      if (period) {
        const input = period.querySelector('input[name="period"]'), trigger = period.querySelector('.analytics-period-trigger'), menu = period.querySelector('.analytics-period-menu'), value = period.querySelector('.analytics-period-value');
        trigger.addEventListener('click', () => {
          const open = !period.classList.contains('is-open'); closePicker(datePicker);
          period.classList.toggle('is-open', open); trigger.setAttribute('aria-expanded', String(open)); menu.setAttribute('aria-hidden', String(!open)); menu.toggleAttribute('inert', !open);
        });
        menu.querySelectorAll('.analytics-period-option').forEach(option => option.addEventListener('click', () => {
          input.value = option.dataset.value; value.textContent = option.textContent.trim();
          menu.querySelectorAll('.analytics-period-option').forEach(item => item.setAttribute('aria-selected', String(item === option)));
          closePicker(period);
        }));
      }
      if (datePicker) {
        const startInput=datePicker.querySelector('input[name="start"]'), endInput=datePicker.querySelector('input[name="end"]'), trigger=datePicker.querySelector('.analytics-date-trigger'), clearButton=datePicker.querySelector('.analytics-date-clear'), display=datePicker.querySelector('.analytics-date-value'), panel=datePicker.querySelector('.analytics-calendar'), title=panel.querySelector('.analytics-calendar-header strong'), days=panel.querySelector('.analytics-calendar-days');
        const parse=value=>{if(!value)return null;const [y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d);};
        const iso=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        const pretty=value=>{const date=parse(value);return date?`${String(date.getDate()).padStart(2,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${date.getFullYear()}`:'';};
        let start=startInput.value, end=endInput.value, selectingEnd=false, visible=parse(start)||new Date(); visible=new Date(visible.getFullYear(),visible.getMonth(),1);
        const sync=()=>{display.textContent=start?(end?`${pretty(start)} - ${pretty(end)}`:`${pretty(start)} - Select end date`):'Select date range';clearButton.hidden=!(start||end);};
        const render=()=>{
          title.textContent=visible.toLocaleDateString('en-US',{month:'long',year:'numeric'}); days.replaceChildren();
          const first=new Date(visible.getFullYear(),visible.getMonth(),1).getDay(), total=new Date(visible.getFullYear(),visible.getMonth()+1,0).getDate();
          for(let i=0;i<first;i++){const blank=document.createElement('span');blank.className='analytics-calendar-spacer';days.append(blank);}
          for(let n=1;n<=total;n++){
            const date=new Date(visible.getFullYear(),visible.getMonth(),n), key=iso(date), button=document.createElement('button');button.type='button';button.className='analytics-calendar-day';button.textContent=n;button.dataset.date=key;button.setAttribute('role','gridcell');
            if(key===iso(new Date()))button.classList.add('is-today');
            if(start&&end&&key>start&&key<end)button.classList.add('is-in-range');
            if(key===start||key===end)button.classList.add('is-range-edge');
            button.addEventListener('click',event=>{
              // The day buttons are replaced during render; keep this click from being
              // mistaken for an outside click by the document-level picker handler.
              event.stopPropagation();
              if(!selectingEnd){start=key;end='';selectingEnd=true;}
              else{if(key<start){end=start;start=key;}else end=key;selectingEnd=false;}
              startInput.value=start;endInput.value=end;sync();render();
            });days.append(button);
          }
        };
        trigger.addEventListener('click',()=>{const open=!datePicker.classList.contains('is-open');closePicker(period);datePicker.classList.toggle('is-open',open);trigger.setAttribute('aria-expanded',String(open));panel.setAttribute('aria-hidden',String(!open));panel.toggleAttribute('inert',!open);if(open)render();});
        panel.querySelectorAll('[data-month-step]').forEach(button=>button.addEventListener('click',()=>{visible=new Date(visible.getFullYear(),visible.getMonth()+Number(button.dataset.monthStep),1);render();}));
        panel.querySelector('[data-calendar-clear]').addEventListener('click',()=>{start='';end='';selectingEnd=false;startInput.value='';endInput.value='';sync();render();});
        datePicker.querySelector('.analytics-date-clear')?.addEventListener('click',event=>{event.stopPropagation();start='';end='';selectingEnd=false;startInput.value='';endInput.value='';sync();render();});
        panel.querySelector('[data-calendar-done]').addEventListener('click',()=>closePicker(datePicker));
        sync();
      }
      if (!overviewControlGlobalsBound) {
        document.addEventListener('click', event => {document.querySelectorAll('.analytics-period-select.is-open,.analytics-date-picker.is-open').forEach(picker=>{if(!picker.contains(event.target)){picker.classList.remove('is-open');picker.querySelector('button[aria-expanded]')?.setAttribute('aria-expanded','false');const menu=picker.querySelector('[role="listbox"],.analytics-calendar');menu?.setAttribute('aria-hidden','true');menu?.setAttribute('inert','');}});});
        document.addEventListener('keydown', event=>{if(event.key==='Escape')document.querySelectorAll('.analytics-period-select.is-open,.analytics-date-picker.is-open').forEach(picker=>{picker.classList.remove('is-open');picker.querySelector('button[aria-expanded]')?.setAttribute('aria-expanded','false');const menu=picker.querySelector('[role="listbox"],.analytics-calendar');menu?.setAttribute('aria-hidden','true');menu?.setAttribute('inert','');});});
        overviewControlGlobalsBound=true;
      }
    });
  }
  function svgNode(tag, attrs, parent) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    parent.append(node);
    return node;
  }
  function drawLineChart(data) {
    const bars=document.getElementById('chartBars'), lines=document.getElementById('chartLines'), labels=document.getElementById('chartLabels'), axis=document.getElementById('chartYAxis');
    if(!bars||!lines||!labels)return;
    bars.replaceChildren();lines.replaceChildren();labels.replaceChildren();axis?.replaceChildren();
    if(!data.length){svgNode('text',{x:350,y:110,'text-anchor':'middle',class:'chart-empty'},labels).textContent='No financial activity recorded yet';return;}
    const max=Math.max(1,...data.flatMap(d=>[d.income||0,d.expenses||0,Math.abs(d.net||0)]));
    const left=52, right=666, base=168, top=27, step=data.length===1?0:(right-left)/(data.length-1), barW=Math.min(22,step*.2), points=[];
    if(axis){const money=new Intl.NumberFormat('en-IN',{maximumFractionDigits:0});for(let i=0;i<5;i++){const value=max*(4-i)/4,y=31+i*35;svgNode('text',{x:43,y:y+3,'text-anchor':'end',class:'chart-axis-label'},axis).textContent=String.fromCharCode(8377)+money.format(value);}}
    data.forEach((item,i)=>{
      const x=data.length===1?366:left+i*step;
      [['income',-barW-3,'#1a1d1f'],['expenses',3,'#6f767e']].forEach(([key,offset,color])=>{
        const h=(item[key]||0)/max*(base-top);
        if(h>0)svgNode('rect',{x:x+offset,y:base-h,width:barW,height:h,rx:4,fill:color},bars);
      });
      const y=base-((item.net||0)-Math.min(0,...data.map(d=>d.net||0)))/(max-Math.min(0,...data.map(d=>d.net||0))||1)*(base-top);
      points.push([x,y]);
      svgNode('text',{x:x,y:194,'text-anchor':'middle'},labels).textContent=item.label;
    });
    if(points.length){
      const underLine=`M ${points[0][0]} ${base} L ${points.map(p=>p.join(' ')).join(' L ')} L ${points[points.length-1][0]} ${base} Z`;
      svgNode('path',{d:underLine,fill:'url(#financialNetFill)',class:'net-area-shadow'},lines);
      svgNode('polyline',{points:points.map(p=>p.join(',')).join(' '),fill:'none',stroke:'#7d8289','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round'},lines);
    }
    points.forEach(([x,y])=>svgNode('circle',{cx:x,cy:y,r:3.7,fill:'#7d8289',stroke:'#fff','stroke-width':1.5},lines));
  }
  function drawGrowth(data) {
    const area=document.getElementById('growthArea'), labels=document.getElementById('growthLabels');
    if(!area||!labels)return;
    area.replaceChildren();labels.replaceChildren();
    if(!data.length)return;
    const count=Math.max(6,data.length), values=Array.from({length:count},(_,i)=>Number(data[i]?.new||0)), names=Array.from({length:count},(_,i)=>data[i]?.label||'');
    const max=Math.max(2,...values), left=43,right=405,top=38,base=151,slot=(right-left)/count,barWidth=Math.min(30,slot*.48);
    [0,.5,1].forEach(fraction=>{
      const y=base-fraction*(base-top), value=Math.round(max*fraction);
      svgNode('line',{x1:left,y1:y,x2:right,y2:y,stroke:fraction===0?'#cfd3d8':'#eceef0','stroke-width':fraction===0?1.2:1},area);
      const tick=svgNode('text',{x:left-9,y:y+3,'text-anchor':'end',class:'growth-axis-label'},labels);tick.textContent=String(value);
    });
    values.forEach((value,i)=>{
      const x=left+slot*(i+.5), height=value?Math.max(4,(value/max)*(base-top)):3, y=base-height;
      const barClass=`growth-bar${value?'':' growth-bar-empty'}${i===count-1?' growth-bar-current':''}`;
      svgNode('rect',{x:x-barWidth/2,y,width:barWidth,height,rx:Math.min(6,barWidth/4),class:barClass},area);
      const amount=svgNode('text',{x,y:Math.max(25,y-8),'text-anchor':'middle',class:'growth-value-label'},labels);amount.textContent=String(value);
      const month=svgNode('text',{x,y:174,'text-anchor':'middle',class:'growth-month-label'},labels);month.textContent=names[i];
    });
  }
  let adminFilterGlobalsBound = false;
  function initAdminFilterControls(root) {
    const container = root || document;
    container.querySelectorAll('[data-admin-filter-select]').forEach(select => {
      if (select.dataset.ready === '1') return;
      select.dataset.ready = '1';
      const input=select.querySelector('input[type="hidden"]'), trigger=select.querySelector('.analytics-period-trigger'), menu=select.querySelector('.analytics-period-menu'), value=select.querySelector('.analytics-period-value');
      trigger.addEventListener('click',()=>{
        const open=!select.classList.contains('is-open');
        document.querySelectorAll('.admin-filter-select.is-open,.admin-single-date-picker.is-open').forEach(item=>{if(item!==select)closeAdminPicker(item);});
        select.classList.toggle('is-open',open);trigger.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-hidden',String(!open));menu.toggleAttribute('inert',!open);
      });
      menu.querySelectorAll('.analytics-period-option').forEach(option=>option.addEventListener('click',()=>{
        input.value=option.dataset.value;value.textContent=option.textContent.trim();
        menu.querySelectorAll('.analytics-period-option').forEach(item=>item.setAttribute('aria-selected',String(item===option)));
        closeAdminPicker(select);
      }));
    });
    container.querySelectorAll('[data-admin-single-date]').forEach(picker=>{
      if(picker.dataset.ready==='1')return;
      picker.dataset.ready='1';
      const input=picker.querySelector('input[type="hidden"]'),trigger=picker.querySelector('.analytics-date-trigger'),display=picker.querySelector('.analytics-date-value'),panel=picker.querySelector('.analytics-calendar'),title=panel.querySelector('.analytics-calendar-header strong'),days=panel.querySelector('.analytics-calendar-days');
      const parse=value=>{if(!value)return null;const [y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d);};
      const iso=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
      const format=value=>{const date=parse(value);return date?`${String(date.getDate()).padStart(2,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${date.getFullYear()}`:'Select date';};
      let selected=input.value, initial=parse(selected)||new Date(), visible=new Date(initial.getFullYear(),initial.getMonth(),1);
      const sync=()=>{display.textContent=format(selected);};
      const render=()=>{
        title.textContent=visible.toLocaleDateString('en-US',{month:'long',year:'numeric'});days.replaceChildren();
        const first=new Date(visible.getFullYear(),visible.getMonth(),1).getDay(),total=new Date(visible.getFullYear(),visible.getMonth()+1,0).getDate(),today=iso(new Date());
        for(let i=0;i<first;i++){const spacer=document.createElement('span');spacer.className='analytics-calendar-spacer';days.append(spacer);}
        for(let number=1;number<=total;number++){
          const date=new Date(visible.getFullYear(),visible.getMonth(),number),key=iso(date),button=document.createElement('button');button.type='button';button.className='analytics-calendar-day';button.textContent=number;button.dataset.date=key;button.setAttribute('role','gridcell');button.setAttribute('aria-label',date.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}));
          if(key===today)button.classList.add('is-today');if(key===selected){button.classList.add('is-range-edge');button.setAttribute('aria-pressed','true');}else button.setAttribute('aria-pressed','false');
          button.addEventListener('click',event=>{event.stopPropagation();selected=key;input.value=key;sync();render();closeAdminPicker(picker);});days.append(button);
        }
      };
      trigger.addEventListener('click',()=>{const open=!picker.classList.contains('is-open');document.querySelectorAll('.admin-filter-select.is-open,.admin-single-date-picker.is-open').forEach(item=>{if(item!==picker)closeAdminPicker(item);});picker.classList.toggle('is-open',open);trigger.setAttribute('aria-expanded',String(open));panel.setAttribute('aria-hidden',String(!open));panel.toggleAttribute('inert',!open);if(open)render();});
      panel.querySelectorAll('[data-month-step]').forEach(button=>button.addEventListener('click',()=>{visible=new Date(visible.getFullYear(),visible.getMonth()+Number(button.dataset.monthStep),1);render();}));
      panel.querySelector('[data-date-clear]').addEventListener('click',()=>{selected='';input.value='';sync();render();});
      panel.querySelector('[data-date-done]').addEventListener('click',()=>closeAdminPicker(picker));
      sync();
    });
    if(!adminFilterGlobalsBound){
      document.addEventListener('click',event=>document.querySelectorAll('.admin-filter-select.is-open,.admin-single-date-picker.is-open').forEach(picker=>{if(!picker.contains(event.target))closeAdminPicker(picker);}));
      document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.admin-filter-select.is-open,.admin-single-date-picker.is-open').forEach(closeAdminPicker);});
      adminFilterGlobalsBound=true;
    }
  }
  function closeAdminPicker(picker) {
    picker.classList.remove('is-open');
    picker.querySelector('button[aria-expanded]')?.setAttribute('aria-expanded','false');
    picker.querySelector('[role="listbox"],.analytics-calendar')?.setAttribute('aria-hidden','true');
    picker.querySelector('[role="listbox"],.analytics-calendar')?.setAttribute('inert','');
  }
  initOverviewControls(document); initAdminFilterControls(document); drawLineChart(readJson('financeData')); drawGrowth(readJson('registrationData'));
})();
