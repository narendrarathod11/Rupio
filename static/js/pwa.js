(() => {
  const installButton = document.querySelector('[data-pwa-install]');
  const helpButton = document.querySelector('[data-pwa-help]');
  const helpPanel = document.querySelector('[data-pwa-instructions]');
  if (!installButton || !helpButton || !helpPanel) return;

  let installPrompt = null;
  let installed = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  let installedCheckPending = false;

  const hideControls = () => {
    installButton.hidden = true;
    helpButton.hidden = true;
    helpPanel.hidden = true;
  };

  const showHelp = () => {
    if (installed || installPrompt || installedCheckPending) return;
    helpButton.hidden = false;
  };

  if (installed) hideControls();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/service-worker.js', { scope: '/' })
      .catch(error => console.error('RUPIO service worker registration failed.', error));
  }

  if (!installed && typeof navigator.getInstalledRelatedApps === 'function') {
    installedCheckPending = true;
    navigator.getInstalledRelatedApps()
      .then(apps => {
        if (apps.length > 0) {
          installed = true;
          hideControls();
        }
      })
      .catch(() => {})
      .finally(() => {
        installedCheckPending = false;
        if (!installed && !installPrompt) showHelp();
      });
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    if (installed) return;
    installPrompt = event;
    installButton.hidden = false;
    helpButton.hidden = true;
    helpPanel.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    installPrompt = null;
    hideControls();
  });

  installButton.addEventListener('click', async () => {
    if (!installPrompt || installed) return;
    const prompt = installPrompt;
    installPrompt = null;
    installButton.hidden = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') {
        helpButton.hidden = true;
      } else {
        showHelp();
      }
    } catch (error) {
      showHelp();
    }
  });

  helpButton.addEventListener('click', () => {
    const opening = helpPanel.hidden;
    helpPanel.hidden = !opening;
    helpButton.setAttribute('aria-expanded', String(opening));
  });

  if (!installed) {
    window.setTimeout(() => {
      installedCheckPending = false;
      showHelp();
    }, 2500);
  }
})();
