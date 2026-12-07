/**
 * TechFix Campo - Integrante 1
 * Instalabilidad PWA sin frameworks, sin librerías externas; asincronía con promesas.
 *
 * - Android/Chrome: beforeinstallprompt + prompt() + userChoice + appinstalled.
 * - iOS/Safari: detección de dispositivo + guía manual Compartir → Agregar a inicio.
 * - No pide permisos de cámara/GPS. Eso pertenece a Integrante 3.
 */
(function (window) {
  'use strict';

  let deferredPrompt = null;
  const BANNER_ID = 'techfix-install-banner';
  const GUIDE_ID = 'techfix-ios-install-guide';

  // =========================================================================
  // DETECCIÓN
  // =========================================================================

  function isIOSDevice() {
    const ua = (window.navigator.userAgent || '').toLowerCase();
    const platform = (window.navigator.platform || '').toLowerCase();
    const maxTouchPoints = window.navigator.maxTouchPoints || 0;

    // iPadOS 13+ puede reportar MacIntel; se detecta por touch.
    return /iphone|ipad|ipod/.test(ua) ||
      /iphone|ipad|ipod/.test(platform) ||
      (platform.indexOf('mac') !== -1 && maxTouchPoints > 1);
  }

  function isStandalone() {
    return window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches);
  }

  function isAndroidChrome() {
    const ua = (window.navigator.userAgent || '').toLowerCase();
    return /android/.test(ua) && /chrome|crios/.test(ua) && !/edg|opr/.test(ua);
  }

  // =========================================================================
  // UI SENCILLA (reutiliza clases .install-banner existentes)
  // =========================================================================

  function hideElement(id) {
    const el = document.getElementById(id);
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  function hideInstallBanner() {
    hideElement(BANNER_ID);
  }

  function hideIOSGuide() {
    hideElement(GUIDE_ID);
  }

  function createInstallBanner(message, buttonLabel, onClick, id) {
    if (!document.body) {
      return;
    }

    hideElement(id);

    const banner = document.createElement('div');
    banner.id = id || BANNER_ID;
    banner.className = 'install-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Instalación de aplicación');

    const p = document.createElement('p');
    p.textContent = message;

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = buttonLabel;
    button.addEventListener('click', onClick);

    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Cerrar';
    close.addEventListener('click', function () {
      hideElement(banner.id);
    });

    banner.appendChild(p);
    banner.appendChild(button);
    banner.appendChild(close);
    document.body.appendChild(banner);
  }

  // =========================================================================
  // ANDROID / CHROME beforeinstallprompt
  // =========================================================================

  function renderInstallBanner() {
    if (!deferredPrompt || isStandalone()) {
      hideInstallBanner();
      return;
    }

    createInstallBanner(
      'Instala TechFix Campo para trabajar offline en campo.',
      'Instalar',
      promptInstall,
      BANNER_ID
    );
  }

  /**
   * Muestra el prompt nativo usando promesas explícitas.
   */
  function promptInstall() {
    if (!deferredPrompt) {
      return Promise.resolve({ outcome: 'unavailable', platform: 'unknown' });
    }

    const event = deferredPrompt;
    deferredPrompt = null;
    hideInstallBanner();

    try {
      // Chrome devuelve una promesa; algunos navegadores no. Promise.resolve normaliza.
      return Promise.resolve(event.prompt()).then(function () {
        return event.userChoice;
      }).then(function (choiceResult) {
        return choiceResult || { outcome: 'unknown', platform: event.platforms || [] };
      }).catch(function (error) {
        return { outcome: 'error', error: error && error.message ? error.message : String(error) };
      });
    } catch (error) {
      return Promise.resolve({ outcome: 'error', error: error && error.message ? error.message : String(error) });
    }
  }

  // =========================================================================
  // iOS / SAFARI GUÍA MANUAL
  // =========================================================================

  function showIOSInstallGuide() {
    if (!isIOSDevice() || isStandalone()) {
      hideIOSGuide();
      return;
    }

    createInstallBanner(
      'En iOS/Safari: toca Compartir → Agregar a inicio. Luego abre TechFix Campo desde la pantalla de inicio.',
      'Entendido',
      function () {
        hideIOSGuide();
      },
      GUIDE_ID
    );
  }

  function iosInstructions() {
    return {
      title: 'Instalar en iOS / Safari',
      steps: [
        'Abre esta página en Safari.',
        'Toca el botón Compartir.',
        'Elige “Agregar a inicio”.',
        'Confirma con “Agregar”.',
        'Abre TechFix Campo desde el icono en la pantalla de inicio.'
      ],
      note: 'En iOS no existe beforeinstallprompt; la instalación es manual.'
    };
  }

  // =========================================================================
  // EVENTOS
  // =========================================================================

  function onBeforeInstallPrompt(event) {
    // Evita que Chrome muestre su banner automático; se muestra UI propia.
    event.preventDefault();
    deferredPrompt = event;
    renderInstallBanner();
  }

  function onAppInstalled() {
    deferredPrompt = null;
    hideInstallBanner();
    hideIOSGuide();
  }

  function init() {
    if (isStandalone()) {
      hideInstallBanner();
      hideIOSGuide();
      return;
    }

    // iOS/Safari no soporta beforeinstallprompt.
    if (isIOSDevice()) {
      showIOSInstallGuide();
    }
  }

  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  window.addEventListener('appinstalled', onAppInstalled);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.TechFixInstall = {
    isIOSDevice: isIOSDevice,
    isStandalone: isStandalone,
    isAndroidChrome: isAndroidChrome,
    promptInstall: promptInstall,
    showIOSInstallGuide: showIOSInstallGuide,
    iosInstructions: iosInstructions,
    hideInstallBanner: hideInstallBanner,
    hideIOSGuide: hideIOSGuide,
    hasDeferredPrompt: function () { return deferredPrompt !== null; }
  };
})(window);
