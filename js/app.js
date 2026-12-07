// === app.js - Orquestador principal ===
(function() {
  'use strict';

  let currentView = 'recepcion';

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
            container.innerHTML = '<h2>📋 Recepción de Equipos</h2><p class="mt-2">Módulo del Integrante 4 (Lógica de Negocio)</p>';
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

      // Fallback para iOS (sin Background Sync)
      if (!('SyncManager' in window)) {
        triggerManualSync();
      }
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
          showToast('Sincronización completada', 'success');
          updateSyncStatus();
          // Recargar vista actual para mostrar datos actualizados
          loadView(currentView);
          break;
        case 'SYNC_ERROR':
          showToast('Error en sincronización', 'error');
          break;
      }
    });
  }

  // Trigger manual sync (fallback iOS)
  // Integrante 3 puede implementar: window.DBHelper.syncOutbox()
  // Contrato: devuelve una promesa; consume con .then() / .catch(); sólo promesas.
  function triggerManualSync() {
    if (window.DBHelper && typeof window.DBHelper.syncOutbox === 'function') {
      return Promise.resolve()
        .then(function() {
          return window.DBHelper.syncOutbox();
        })
        .then(function() {
          showToast('Sincronización manual completada', 'success');
        })
        .catch(function(error) {
          console.error('Error en sync manual:', error);
          showToast('Error en sincronización', 'error');
        });
    }

    // Punto de integración todavía no registrado por Integrante 3.
    return Promise.resolve({ ok: false, skipped: true, reason: 'syncOutbox no registrado' });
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
    triggerManualSync: triggerManualSync
  };

  // Iniciar cuando el DOM esté listo
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();