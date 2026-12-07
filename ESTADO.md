# 📊 Estado actual del proyecto — TechFix Campo

**Fecha:** 06/12/2026
**Rama:** `feature/sync-geo`
**Working tree:** cambios listos para revisar/commit
**Historial base:** `4b3ea54` Merge PR #2 (`fix`) · `5988542` Implementación y correcciones · `5751350` Merge PR #1 (`feature/geo`)

> Este documento resume el estado real del código frente a lo descrito en `README.md`.

## ✅ Completado en esta rama (Integrante 3)

| Módulo | Estado | Detalle |
|---|---|---|
| **App Shell / PWA** (Integrante 1) | 🟢 Completo | `index.html`, `manifest.json`, iconos 192/512 + apple-touch, `.nojekyll`, meta iOS. |
| **Service Worker** (Integrante 1) | 🟢 Completo | `sw.js`: precache del shell, Cache First, TTL 12 h/24 h con `x-sw-timestamp`, Network First + fallback, FIFO 25 y poda por cuota. |
| **Instalabilidad** (Integrante 1) | 🟢 Completo | `js/install-helper.js`: `beforeinstallprompt`, banner propio, guía manual iOS. Se eliminó el duplicado vacío `install-helper.js` de la raíz. |
| **IndexedDB** (Integrante 2) | 🟢 Completo | `js/db-helper.js` (v2): 4 stores, índices, transacciones promisificadas, snapshot `recepcionOriginal`, bitácora atómica, `verificarGarantiaPorSerie`. |
| **Cámara** (Integrante 3) | 🟢 Completo | `js/camera-helper.js`: API `TechFixCamara`, pre-permiso ético, frontal/trasera, captura JPEG comprimida. Se retiró el botón de prueba que omitía el permiso. |
| **GPS / visita** (Integrante 3) | 🟢 Completo | `js/geo-helper.js`: Haversine, `validarVisitaDomiciliaria` con regla `accuracy <= 50` y `distancia > 200`, nota aclaratoria obligatoria, simulador de GPS para pruebas. `js/visita-helper.js` monta la UI de pre-permiso, discrepancia y Plan B manual en Recepción. |
| **Sincronización** (Integrante 3) | 🟢 Completo | `DBHelper.syncOutbox()` + `TechFixDB.syncOutbox()` contra `js/mock-server.js`; listener `sync` en `sw.js` con `SYNC_STARTED/COMPLETED/ERROR`; fallback `online` en `app.js` sólo cuando no existe `SyncManager`. |
| **Orquestador** | 🟢 Completo para el alcance | `js/app.js`: registro SW, toasts, navegación, montaje de Recepción, registro de Background Sync, configuración del mock y sync manual/nativo. |

## 🔁 Servidor simulado (sin backend)

`js/mock-server.js` expone `TechFixMockServidor` en la página **y** en el Service Worker:

- `configurar({ latenciaMs, modo, tasaFallo, rechazarFolios, rechazarTipos })` — `modo`: `exito` | `fallo_red` | `rechazo`.
- `enviarOperacion(operacion)` devuelve una promesa con `{ ok, idServidor, ... }` o un `Error` con `codigo`:
  - `RECHAZADO_SERVIDOR` → la orden se marca **`rechazado`**.
  - `FALLO_RED` / otros → la orden se mantiene **`pendiente`** para reintento.
- `estadisticas()` y `reiniciar()` para pruebas.

La configuración del SW es independiente: `App.configurarMockServidor(config)` envía el mensaje `TECHFIX_CONFIG_MOCK`.

## ⚠️ Brechas restantes

1. **Lógica de negocio del Integrante 4.** `js/business-logic.js` sigue vacío y no se importa: faltan RN-01…RN-07, cotizador y panel de taller.
2. **Vistas de Órdenes y Taller** siguen siendo placeholders; Recepción ya tiene la validación de visita, pero aún no guarda una orden completa.
3. **Sin backend real.** El "servidor" es el mock configurable; cuando exista un API real, basta con sustituir `TechFixMockServidor.enviarOperacion` manteniendo el contrato de promesas.
4. **Sin `package.json`, tests automatizados ni lint** dentro del repositorio (la verificación se hizo con `node --check` y arneses temporales).

## 🧪 Cómo probar el flujo completo

```js
// 1) Éxito: sincronización normal
App.configurarMockServidor({ latenciaMs: 300, modo: 'exito' })
App.triggerManualSync()                 // Safari/iOS
App.dispararSyncDesdeSW()               // Chrome: fuerza el flujo del SW

// 2) Rechazo del servidor
App.configurarMockServidor({ latenciaMs: 300, rechazarFolios: ['TF-002'] })

// 3) Caída de red (la orden queda pendiente; cambia a exito y vuelve a sincronizar)
App.configurarMockServidor({ latenciaMs: 300, modo: 'fallo_red' })

// 4) GPS determinista (siempre se muestra primero el aviso de pre-permiso)
TechFixGeo.configurarPrueba({
  posicion: { latitud: 19.4326, longitud: -99.1332, precisionMetros: 20 },
  latenciaMs: 100
})
TechFixGeo.configurarPrueba({ error: { code: 1 } })  // activa Plan B
TechFixGeo.configurarPrueba(null)                    // vuelve al GPS real
```

## 🏁 Conclusión

La base PWA y el alcance del Integrante 3 quedan funcionales de extremo a extremo sin servidor externo: caché, persistencia, cámara, GPS con Plan B y sincronización con estados `pendiente`/`sincronizado`/`rechazado`. El proyecto queda aproximadamente en un **75 %**, con el trabajo restante concentrado en la lógica de negocio y las vistas del Integrante 4.
