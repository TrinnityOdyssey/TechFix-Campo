// === app.js - Orquestador principal ===
(function() {
  'use strict';

  let currentView = 'recepcion';
  const SYNC_TAG = 'techfix-sync-outbox';

  // Registro y puente de mensajes del Service Worker (Integrante 1 / 3)
  function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      console.warn('[App] Service Workers no soportados en este navegador');
      return;
    }

    // Escuchar mensajes enviados desde sw.js hacia la UI
    navigator.serviceWorker.addEventListener('message', function(event) {
      if (event.data && event.data.type) {
        window.dispatchEvent(new CustomEvent('sw-message', {
          detail: event.data
        }));
      }
    });

    const registerSW = function() {
      navigator.serviceWorker.register('./sw.js')
        .then(function(registration) {
          console.log('[App] SW registrado con scope:', registration.scope);
        })
        .catch(function(error) {
          console.error('[App] Fallo en registro del SW:', error);
        });
    };

    if (document.readyState === 'complete') {
      registerSW();
    } else {
      window.addEventListener('load', registerSW);
    }
  }

  // Inicialización
  function init() {
    setupServiceWorker();
    setupNavigation();
    setupOnlineOfflineDetection();
    setupSWMessages();
    loadView(currentView);
    updateSyncStatus();
  }

  // Navegación entre vistas
  function setupNavigation() {
    const navButtons = document.querySelectorAll('.nav-btn');

    navButtons.forEach(function(btn) {
      btn.addEventListener('click', function() {
        const view = this.getAttribute('data-view');

        // Actualizar botón activo
        navButtons.forEach(function(b) { b.classList.remove('active'); });
        this.classList.add('active');

        // Cargar vista
        currentView = view;
        loadView(view);
      });
    });
  }

  // Promisificación explícita de temporizadores; consumo con .then() / .catch().
  function delay(milliseconds) {
    return new Promise(function(resolve) {
      setTimeout(resolve, milliseconds);
    });
  }

  // Cargar vista según módulo
  function loadView(viewName) {
    const container = document.getElementById('view-container');

    // Mostrar loading
    container.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Cargando...</p></div>';

    // Simular carga de vista (aquí cada integrante implementará su módulo)
    return delay(500)
      .then(function() {
        switch(viewName) {
          case 'recepcion':
            container.innerHTML =
              '<h2>📋 Recepción de Equipos</h2>' +
              '<p class="mt-2">Validación de visita (Integrante 3). La lógica de negocio del Integrante 4 se conectará aquí.</p>' +
              '<div id="visita-container"></div>';
            if (window.TechFixVisita && typeof window.TechFixVisita.montar === 'function') {
              window.TechFixVisita.montar(document.getElementById('visita-container'));
            }
            break;
          case 'ordenes':
            container.innerHTML = '<h2>📦 Órdenes de Servicio</h2><p class="mt-2">Módulo del Integrante 4 (Panel de Taller)</p>';
            break;
          case 'taller':
            container.innerHTML = '<h2>🏭 Panel de Taller</h2><p class="mt-2">Módulo del Integrante 4 (Métricas)</p>';
            break;
        }
      })
      .catch(function(error) {
        console.error('Error al cargar vista:', error);
      });
  }

  // Detección online/offline
  function setupOnlineOfflineDetection() {
    window.addEventListener('online', function() {
      updateSyncStatus();
      showToast('Conexión restaurada', 'success');

      // Native: el SW ejecuta el outbox y notifica SYNC_STARTED/COMPLETED/ERROR.
      if ('SyncManager' in window) {
        registrarSincronizacionBackground().catch(function(error) {
          console.error('[App] No se pudo registrar Background Sync:', error);
        });
        return;
      }

      // Fallback EXCLUSIVO para Safari/iOS (sin SyncManager).
      triggerManualSync();
    });

    window.addEventListener('offline', function() {
      updateSyncStatus();
      showToast('Modo offline activado', 'warning');
    });
  }

  // Actualizar indicador de estado
  function updateSyncStatus() {
    const statusBadge = document.getElementById('sync-status');

    if (navigator.onLine) {
      statusBadge.textContent = '● Online';
      statusBadge.className = 'status-badge online';
    } else {
      statusBadge.textContent = '● Offline';
      statusBadge.className = 'status-badge offline';
    }
  }

  // Escuchar mensajes del Service Worker
  function setupSWMessages() {
    window.addEventListener('sw-message', function(event) {
      const data = event.detail;

      switch(data.type) {
        case 'SYNC_STARTED':
          showToast('Sincronizando órdenes...', 'info');
          break;
        case 'SYNC_COMPLETED':
          showToast(
            'Sincronización completada (' + (data.summary ? data.summary.sincronizados : 0) + ')',
            'success'
          );
          updateSyncStatus();
          // Recargar vista actual para mostrar datos actualizados
          loadView(currentView);
          break;
        case 'SYNC_ERROR':
          showToast('Error en sincronización: ' + (data.error || 'desconocido'), 'error');
          break;
      }
    });
  }

  // Registra Background Sync nativo. Integrante 4 debe llamarlo después de
  // guardar una orden/offline. El SW hará el envío real del outbox.
  function registrarSincronizacionBackground() {
    if (!('serviceWorker' in navigator) || !('SyncManager' in window)) {
      return Promise.resolve({ ok: false, reason: 'Background Sync no soportado' });
    }

    return navigator.serviceWorker.ready
      .then(function(registration) {
        if (!registration.sync || typeof registration.sync.register !== 'function') {
          return { ok: false, reason: 'SyncManager sin register' };
        }

        return registration.sync.register(SYNC_TAG).then(function() {
          return { ok: true, tag: SYNC_TAG };
        });
      })
      .catch(function(error) {
        return { ok: false, error: error && error.message ? error.message : String(error) };
      });
  }

  // Fuerza el flujo del SW (útil para pruebas con Chrome DevTools).
  function dispararSyncDesdeSW() {
    if (!('serviceWorker' in navigator)) {
      return Promise.resolve({ ok: false, reason: 'Service Worker no soportado' });
    }

    return navigator.serviceWorker.ready
      .then(function(registration) {
        if (!registration.active) {
          return { ok: false, reason: 'SW activo no disponible' };
        }

        registration.active.postMessage({ type: 'TECHFIX_SYNC_NOW' });
        return { ok: true, tag: SYNC_TAG };
      })
      .catch(function(error) {
        console.error('[App] Error al disparar sync del SW:', error);
        return { ok: false, error: error && error.message ? error.message : String(error) };
      });
  }

  // Configura el servidor simulado en la página y en el Service Worker.
  // Ej.: App.configurarMockServidor({ latenciaMs: 400, rechazarFolios: ['TF-002'] })
  function configurarMockServidor(config) {
    if (window.TechFixMockServidor && typeof window.TechFixMockServidor.configurar === 'function') {
      window.TechFixMockServidor.configurar(config);
    }

    if (!('serviceWorker' in navigator)) {
      return Promise.resolve({ pagina: true, serviceWorker: false });
    }

    return navigator.serviceWorker.ready
      .then(function(registration) {
        if (registration.active) {
          registration.active.postMessage({ type: 'TECHFIX_CONFIG_MOCK', config: config });
        }

        return { pagina: true, serviceWorker: !!registration.active };
      })
      .catch(function(error) {
        console.error('[App] No se pudo configurar el mock del SW:', error);
        return { pagina: true, serviceWorker: false };
      });
  }

  // Trigger manual sync (fallback iOS). Contrato: promesas, sin async/await.
  function triggerManualSync() {
    if (!window.DBHelper || typeof window.DBHelper.syncOutbox !== 'function') {
      return Promise.resolve({ ok: false, skipped: true, reason: 'syncOutbox no registrado' });
    }

    return Promise.resolve()
      .then(function() {
        return window.DBHelper.syncOutbox();
      })
      .then(function(resumen) {
        if (!resumen || resumen.total === 0) {
          showToast('Sin órdenes pendientes de sincronizar', 'info');
        } else if (resumen.ok) {
          showToast('Sincronización completada (' + resumen.sincronizados + ')', 'success');
        } else {
          showToast(
            'Sincronización parcial: ' + resumen.rechazados + ' rechazadas, ' +
            resumen.pendientes + ' pendientes',
            'warning'
          );
        }

        return resumen;
      })
      .catch(function(error) {
        console.error('Error en sync manual:', error);
        showToast('Error en sincronización', 'error');
        return { ok: false, error: error && error.message ? error.message : String(error) };
      });
  }

  // Sistema de notificaciones toast
  function showToast(message, type) {
    type = type || 'info';
    const container = document.getElementById('toast-container');

    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = message;

    container.appendChild(toast);

    // Remover después de 3 segundos
    delay(3000)
      .then(function() {
        toast.style.animation = 'slideIn 0.3s ease-out reverse';
        return delay(300);
      })
      .then(function() {
        toast.remove();
      })
      .catch(function(error) {
        console.error('Error en animación de notificación:', error);
        toast.remove();
      });
  }

  // Exponer funciones globales
  window.App = {
    showToast: showToast,
    loadView: loadView,
    updateSyncStatus: updateSyncStatus,
    triggerManualSync: triggerManualSync,
    registrarSincronizacionBackground: registrarSincronizacionBackground,
    dispararSyncDesdeSW: dispararSyncDesdeSW,
    configurarMockServidor: configurarMockServidor
  };

  // Iniciar cuando el DOM esté listo
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();