'use strict';

/**
 * TechFix Campo - Service Worker
 * Integrante 1: Arquitectura base, Cache API e instalabilidad.
 *
 * Restricciones:
 * - 100% Vanilla JS, sin Workbox ni librerías externas.
 * - Asincronía con new Promise(), .then(), .catch(), Promise.all(); sin bloqueo sincrónico.
 * - Rutas relativas "./" para GitHub Pages en subruta.
 *Etiqueta <video>
 compatible con móviles: Inserta <video id="visor-camara" autoplay playsinline muted></video>
. (El atributo playsinline
 es indispensable para que iOS/Safari no abra un reproductor en pantalla completa al encender la cámara).
 * Estrategias:
 * - App Shell: Cache First + precache.
 * - Catálogo de servicios/tarifas/refacciones: Cache First + TTL 12h con x-sw-timestamp.
 * - Técnicos y clientes: Cache First + TTL 24h con x-sw-timestamp.
 * - Estatus de órdenes: Network First + fallback a caché.
 * - Historial/bitácora: Network First + fallback a caché dinámica.
 * - Caché dinámica limitada FIFO a 25 registros.
 * - Control básico de cuota: poda FIFO + manejo QuotaExceededError.
 *
 * Integrante 3 puede añadir Background Sync en este archivo sin borrar listeners de Integrante 1.
 */

// Integrante 3: servidor simulado + persistencia (mismo código que en la página).
importScripts('./js/mock-server.js');
importScripts('./js/db-helper.js');

// Versión de publicación: subir ambas constantes fuerza una nueva instalación
// del SW en dispositivos que ya tenían la versión anterior.
const CACHE_VERSION = 'v2';
const SHELL_CACHE = 'techfix-campo-shell-v3';
const DATA_CACHE = 'techfix-campo-data-' + CACHE_VERSION;
const HISTORY_CACHE = 'techfix-campo-history-' + CACHE_VERSION;
const CACHE_PREFIX = 'techfix-campo-';
const SYNC_TAG = 'techfix-sync-outbox';

const MAX_HISTORY_ENTRIES = 25;

const CATALOGO_TTL_MS = 12 * 60 * 60 * 1000; // CatalogoServicios: TTL 12h.
const TECNICOS_CLIENTES_TTL_MS = 24 * 60 * 60 * 1000; // Técnicos/Clientes: TTL 24h.

const X_SW_TIMESTAMP = 'x-sw-timestamp';

// Precache App Shell. Incluye todos los módulos cargados por index.html.
const APP_SHELL = Object.freeze([
  './',
  './index.html',
  './manifest.json',
  './style/main.css',
  './js/app.js',
  './js/mock-server.js',
  './js/db-helper.js',
  './js/camera-helper.js',
  './js/geo-helper.js',
  './js/visita-helper.js',
  './js/install-helper.js',
  './js/business-logic.js',
  './js/recepcion-helper.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png'
]);

// Object.freeze protege contra mutaciones accidentales; const protege contra reasignación.

// =========================================================================
// UTILIDADES DE PROMESAS / CACHE API
// =========================================================================

function isCacheableResponse(response) {
  return !!response && (response.ok || response.status === 0);
}

function responseWithTimestamp(response) {
  const headers = new Headers(response.headers);
  headers.set(X_SW_TIMESTAMP, String(Date.now()));

  return new Response(response.body, {
    status: response.status || 200,
    statusText: response.statusText || '',
    headers: headers
  });
}

function getTimestamp(response) {
  const value = response.headers.get(X_SW_TIMESTAMP);
  const timestamp = value ? Number(value) : NaN;
  return Number.isFinite(timestamp) ? timestamp : NaN;
}

function isQuotaError(error) {
  if (!error) {
    return false;
  }

  const name = error.name || '';
  const message = String(error.message || '').toLowerCase();

  return name === 'QuotaExceededError' ||
    name === 'QUOTA_EXCEEDED_ERR' ||
    message.indexOf('quota') !== -1 ||
    message.indexOf('storage') !== -1;
}

/**
 * FIFO: conserva los N registros más recientes.
 * `cache.keys()` se consume en orden de inserción; al re-put se hace delete antes para mover al final.
 */
function trimCacheFIFO(cache, maxEntries) {
  return cache.keys().then(function (keys) {
    const excess = keys.length - maxEntries;

    if (excess <= 0) {
      return Promise.resolve([]);
    }

    return Promise.all(keys.slice(0, excess).map(function (request) {
      return cache.delete(request);
    }));
  });
}

/**
 * Poda todas las cachés propias si el navegador reporta presión de cuota.
 */
function evictOnQuota() {
  return caches.keys().then(function (names) {
    return Promise.all(names.map(function (name) {
      if (name.indexOf(CACHE_PREFIX) === 0 && name !== SHELL_CACHE) {
        return caches.delete(name);
      }

      return Promise.resolve(false);
    }));
  }).catch(function () {
    return Promise.resolve([]);
  });
}

function safeCachePut(cacheName, request, response, maxEntries) {
  if (!isCacheableResponse(response)) {
    return Promise.resolve(false);
  }

  return caches.open(cacheName).then(function (cache) {
    // Borrar antes de poner mueve la entrada al final (FIFO).
    return cache.delete(request).then(function () {
      return cache.put(request, response.clone());
    }).then(function () {
      return trimCacheFIFO(cache, maxEntries);
    }).then(function () {
      return true;
    }).catch(function (error) {
      if (isQuotaError(error)) {
        return evictOnQuota().then(function () {
          return caches.open(cacheName);
        }).then(function (freshCache) {
          return freshCache.put(request, response.clone()).then(function () {
            return trimCacheFIFO(freshCache, maxEntries);
          });
        }).then(function () {
          return true;
        }).catch(function () {
          // No romper respuesta de red por fallo de caché/quota.
          return false;
        });
      }

      // Fallo de caché no debe romper respuesta de red.
      return false;
    });
  }).catch(function () {
    return false;
  });
}

function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      if (cached) {
        return cached;
      }

      return fetch(request).then(function (response) {
        if (isCacheableResponse(response)) {
          return safeCachePut(cacheName, request, response, 1000000).then(function () {
            return response;
          });
        }

        return response;
      }).catch(function () {
        if (cached) {
          return cached;
        }

        if (request.mode === 'navigate') {
          return caches.open(cacheName).then(function (shellCache) {
            return shellCache.match('./index.html');
          }).then(function (shell) {
            return shell || caches.match('./index.html') || Response.error();
          });
        }

        return Response.error();
      });
    });
  }).catch(function () {
    return caches.match(request).then(function (cached) {
      return cached || Response.error();
    });
  });
}

function networkFirst(request, cacheName, maxEntries) {
  const entries = typeof maxEntries === 'number' ? maxEntries : 1000000;

  return caches.open(cacheName).then(function (cache) {
    return fetch(request).then(function (response) {
      if (isCacheableResponse(response)) {
        return safeCachePut(cacheName, request, response, entries).then(function () {
          return response;
        });
      }

      return response;
    }).catch(function () {
      return cache.match(request).then(function (cached) {
        return cached || caches.match(request) || Response.error();
      });
    });
  }).catch(function () {
    return caches.match(request).then(function (cached) {
      return cached || Response.error();
    });
  });
}

/**
 * Cache First con TTL `x-sw-timestamp`.
 * Si falta red y hay stale cache, se usa stale offline.
 */
function cacheFirstWithTTL(request, cacheName, ttlMs) {
  return caches.open(cacheName).then(function (cache) {
    return cache.match(request).then(function (cached) {
      const timestamp = cached ? getTimestamp(cached) : NaN;
      const fresh = cached && Number.isFinite(timestamp) && (Date.now() - timestamp) < ttlMs;

      if (cached && fresh) {
        return cached;
      }

      return fetch(request).then(function (response) {
        if (isCacheableResponse(response)) {
          const responseToCache = responseWithTimestamp(response.clone());

          return safeCachePut(cacheName, request, responseToCache, 1000000).then(function () {
            return responseToCache;
          });
        }

        return response;
      }).catch(function () {
        if (cached) {
          return cached;
        }

        return Response.error();
      });
    });
  }).catch(function () {
    return Response.error();
  });
}

function networkFirstWithHistoryCache(request) {
  return caches.open(HISTORY_CACHE).then(function (cache) {
    return fetch(request).then(function (response) {
      if (isCacheableResponse(response)) {
        return safeCachePut(HISTORY_CACHE, request, response, MAX_HISTORY_ENTRIES).then(function () {
          return response;
        });
      }

      return response;
    }).catch(function () {
      return cache.match(request).then(function (cached) {
        return cached || Response.error();
      });
    });
  }).catch(function () {
    return caches.match(request).then(function (cached) {
      return cached || Response.error();
    });
  });
}

// =========================================================================
// CLASIFICACIÓN DE RUTAS
// =========================================================================

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function pathOf(url) {
  return (url.pathname || '').toLowerCase();
}

function isCatalogoRequest(url) {
  const p = pathOf(url);

  return p.indexOf('catalogo_servicios') !== -1 ||
    p.indexOf('catalogo') !== -1 ||
    p.indexOf('tarifas') !== -1 ||
    p.indexOf('refacciones') !== -1 ||
    p.indexOf('servicios') !== -1;
}

function isTecnicosRequest(url) {
  return pathOf(url).indexOf('tecnicos') !== -1;
}

function isClientesRequest(url) {
  return pathOf(url).indexOf('clientes') !== -1;
}

function isOrderStatusRequest(url) {
  const p = pathOf(url);

  return p.indexOf('estatus') !== -1 ||
    p.indexOf('estado') !== -1 ||
    p.indexOf('ordenes') !== -1 ||
    p.indexOf('orden-servicio') !== -1 ||
    p.indexOf('ordenes-servicio') !== -1;
}

function isHistoryRequest(url) {
  const p = pathOf(url);

  return p.indexOf('historial') !== -1 ||
    p.indexOf('bitacora') !== -1 ||
    p.indexOf('historial-ordenes') !== -1 ||
    p.indexOf('/historial/') !== -1;
}

function isAppShellAsset(request) {
  const url = new URL(request.url);
  const p = pathOf(url);

  return request.mode === 'navigate' ||
    p.endsWith('.html') ||
    p.endsWith('.css') ||
    p.endsWith('.js') ||
    p.endsWith('manifest.json') ||
    p.endsWith('.png') ||
    p.endsWith('.svg') ||
    p.endsWith('.ico') ||
    p === '/' ||
    p.endsWith('/');
}

// =========================================================================
// BACKGROUND SYNC - Integrante 3
// =========================================================================

/** Envía un mensaje a todas las pestañas activas (y no controladas). */
function notificarClientes(mensaje) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(function (clientes) {
      return Promise.all(clientes.map(function (cliente) {
        try {
          cliente.postMessage(mensaje);
        } catch (ignore) { /* una pestaña cerrada no debe romper el sync */ }

        return Promise.resolve(true);
      }));
    })
    .catch(function () {
      return Promise.resolve([]);
    });
}

/**
 * Ejecuta syncOutbox() y republica los eventos que app.js ya escucha:
 * SYNC_STARTED -> SYNC_COMPLETED | SYNC_ERROR.
 */
function ejecutarSincronizacionDesdeSW() {
  return notificarClientes({ type: 'SYNC_STARTED', tag: SYNC_TAG, timestamp: Date.now() })
    .then(function () {
      return self.DBHelper.syncOutbox();
    })
    .then(function (resumen) {
      return notificarClientes({
        type: 'SYNC_COMPLETED',
        tag: SYNC_TAG,
        summary: resumen,
        timestamp: Date.now()
      }).then(function () {
        return resumen;
      });
    })
    .catch(function (error) {
      const detalle = error && error.message ? error.message : String(error);

      return notificarClientes({
        type: 'SYNC_ERROR',
        tag: SYNC_TAG,
        error: detalle,
        timestamp: Date.now()
      }).then(function () {
        throw error;
      });
    });
}

// =========================================================================
// SERVICE WORKER EVENTS - Integrante 1
// =========================================================================

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return cache.addAll(APP_SHELL);
    }).then(function () {
      return self.skipWaiting();
    }).catch(function (error) {
      console.error('[SW] Falló el precache del App Shell:', error);
      throw error;
    })
  );
});

self.addEventListener('activate', function (event) {
  // Limpieza SÓLO de Cache Storage. IndexedDB (techfix_campo_db) NO se
  // elimina: conserva outbox_ordenes, bitácora, catálogo y clientes.
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        if (name.indexOf(CACHE_PREFIX) === 0 &&
            name !== SHELL_CACHE &&
            name !== DATA_CACHE &&
            name !== HISTORY_CACHE) {
          return caches.delete(name);
        }

        return Promise.resolve(false);
      }));
    }).then(function () {
      // Poda FIFO defensiva al activar.
      return caches.open(HISTORY_CACHE).then(function (cache) {
        return trimCacheFIFO(cache, MAX_HISTORY_ENTRIES);
      });
    }).then(function () {
      return self.clients.claim();
    }).catch(function (error) {
      console.error('[SW] Falló la activación / limpieza de caché:', error);
      throw error;
    })
  );
});

self.addEventListener('fetch', function (event) {
  const request = event.request;

  // No cachear mutaciones. Outbox/Background Sync es responsabilidad del Integrante 3.
  if (request.method !== 'GET') {
    return;
  }

  let url;

  try {
    url = new URL(request.url);
  } catch (ignore) {
    return;
  }

  // No interceptar cross-origin (CDN, API externa, etc.). Vanilla sin libs externas.
  if (!isSameOrigin(url)) {
    return;
  }

  // App Shell Cache First + fallback offline index.
  if (isAppShellAsset(request)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  // Catálogo de servicios / tarifas / refacciones: Cache First + TTL 12h + x-sw-timestamp.
  if (isCatalogoRequest(url)) {
    event.respondWith(cacheFirstWithTTL(request, DATA_CACHE, CATALOGO_TTL_MS));
    return;
  }

  // Técnicos: Cache First + TTL 24h + x-sw-timestamp.
  if (isTecnicosRequest(url)) {
    event.respondWith(cacheFirstWithTTL(request, DATA_CACHE, TECNICOS_CLIENTES_TTL_MS));
    return;
  }

  // Clientes: Cache First + TTL 24h + x-sw-timestamp.
  if (isClientesRequest(url)) {
    event.respondWith(cacheFirstWithTTL(request, DATA_CACHE, TECNICOS_CLIENTES_TTL_MS));
    return;
  }

  // Historial / bitácora: Network First + fallback FIFO 25.
  if (isHistoryRequest(url)) {
    event.respondWith(networkFirstWithHistoryCache(request));
    return;
  }

  // Estatus de órdenes: Network First + fallback a caché.
  if (isOrderStatusRequest(url)) {
    event.respondWith(networkFirst(request, DATA_CACHE, MAX_HISTORY_ENTRIES));
    return;
  }

  // Resto same-origin GET: Cache First defensivo.
  event.respondWith(cacheFirst(request, SHELL_CACHE));
});

// Mensajes: diagnóstico (Integrante 1) + configuración del mock / sync manual (Integrante 3).
self.addEventListener('message', function (event) {
  if (!event.data || !event.data.type) {
    return;
  }

  if (event.data.type === 'TECHFIX_GET_CACHE_VERSION') {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({
        type: 'TECHFIX_CACHE_VERSION',
        version: CACHE_VERSION,
        shellCache: SHELL_CACHE,
        dataCache: DATA_CACHE,
        historyCache: HISTORY_CACHE,
        maxHistoryEntries: MAX_HISTORY_ENTRIES
      });
    }
    return;
  }

  // La configuración del SW es independiente de la de la página.
  if (event.data.type === 'TECHFIX_CONFIG_MOCK') {
    if (self.TechFixMockServidor && event.data.config) {
      self.TechFixMockServidor.configurar(event.data.config);
    }
    return;
  }

  if (event.data.type === 'TECHFIX_SYNC_NOW') {
    event.waitUntil(ejecutarSincronizacionDesdeSW().catch(function () {
      // El error ya se notificó a las pestañas mediante SYNC_ERROR.
    }));
  }
});

// Background Sync nativo (Chrome/Android). Safari/iOS usa el fallback 'online' de app.js.
self.addEventListener('sync', function (event) {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(ejecutarSincronizacionDesdeSW());
  }
});
