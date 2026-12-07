# 📊 Estado actual del proyecto — TechFix Campo

**Fecha:** 07/12/2026
**Rama:** `develop`
**Último commit:** `bb416dd` feat(modulo-4): implementa lógica de negocio, cotizador y panel de taller
**Working tree:** cambios sin commitear: asistente de Recepción+Cotización (`js/recepcion-helper.js` nuevo, `index.html`, `js/app.js`, `sw.js`, `style/main.css`)
**Historial base:** `bb416dd` Módulo 4 · `fc4cac4` geo completa · `4b3ea54` Merge PR #2 (`fix`) · `5988542` Implementación y correcciones · `5751350` Merge PR #1 (`feature/geo`)

> Este documento resume el estado real del código frente a lo descrito en `README.md` y `contexto.md`.
> Última verificación: 07/12/2026 en navegador Chromium con servidor local: **0 errores y 0 advertencias en consola**.

## ✅ Verificado y funcional

| Módulo | Estado | Detalle |
|---|---|---|
| **App Shell / PWA** (Integrante 1) | 🟢 Completo básico | `index.html`, `manifest.json`, iconos 192/512 + apple-touch, `.nojekyll`, meta iOS. |
| **Service Worker** (Integrante 1) | 🟢 Completo | `sw.js`: precache del shell (incluye `business-logic.js`), Cache First, TTL 12 h/24 h con `x-sw-timestamp`, Network First + fallback, FIFO 25 y poda por cuota, Background Sync y mensajes. |
| **Instalabilidad** (Integrante 1) | 🟢 Completo | `js/install-helper.js`: `beforeinstallprompt`, banner propio, guía manual iOS. |
| **IndexedDB** (Integrante 2) | 🟢 Completo | `js/db-helper.js` (v2): 4 stores, índices, transacciones promisificadas (resuelven en `tx.oncomplete`), snapshot `recepcionOriginal`, bitácora atómica, `verificarGarantiaPorSerie`. |
| **Cámara** (Integrante 3) | 🟢 Completo | `js/camera-helper.js`: API `TechFixCamara`, pre-permiso ético, frontal/trasera, captura JPEG comprimida. |
| **GPS / visita** (Integrante 3) | 🟢 Completo | `js/geo-helper.js`: Haversine, `validarVisitaDomiciliaria` con regla `accuracy <= 50` y `distancia > 200`, nota aclaratoria obligatoria, simulador de GPS. `js/visita-helper.js` monta la UI de pre-permiso, discrepancia y Plan B manual en Recepción. |
| **Sincronización** (Integrante 3) | 🟢 Completo | `DBHelper.syncOutbox()` contra `js/mock-server.js`; listener `sync` en `sw.js` con `SYNC_STARTED/COMPLETED/ERROR`; fallback `online` en `app.js` para iOS. Desde 07/12 también se sincroniza automáticamente al guardar una orden o cambiar un estatus (inmediato si hay red; Background Sync si está offline). |
| **Orquestador** (Integrante 1/4) | 🟢 Completo para el alcance | `js/app.js`: registro SW, toasts, navegación Recepción/Órdenes/Cotizador/Taller, montaje de Recepción, configuración del mock y sync manual/nativo. |
| **Lógica de negocio** (Integrante 4) | 🟢 Completo | `js/business-logic.js`: RN-04 (garantía < 30 días), RN-05 (cotización desde catálogo + anticipo 30% en total > $1,500), RN-06 (bloqueo de entrega con saldo o sin prueba funcional), RN-07 (recepción inmutable en órdenes sincronizadas), validación de orden y métricas. |
| **Flujo de Recepción + Cotización** (Integrante 4) | 🟢 Completo | `js/recepcion-helper.js`: asistente de 4 pasos (Ubicación GPS o manual con foto de fachada → Cliente → Equipo con foto obligatoria → Cotización y registro). Fusiona Recepción y Cotizador en una sola vista. |
| **Vistas de Órdenes y Taller** (Integrante 4) | 🟢 Completo | Panel de Taller (filtros, cambio de estatus, liquidación) y Tablero de Métricas (KPIs, ranking de fallas, cobranza). El Cotizador anterior sigue disponible programáticamente vía `App.loadView('cotizador')`. |

## 🔁 Servidor simulado (sin backend)

`js/mock-server.js` expone `TechFixMockServidor` en la página **y** en el Service Worker:

- `configurar({ latenciaMs, modo, tasaFallo, rechazarFolios, rechazarTipos })` — `modo`: `exito` | `fallo_red` | `rechazo`.
- `enviarOperacion(operacion)` devuelve una promesa con `{ ok, idServidor, ... }` o un `Error` con `codigo`:
  - `RECHAZADO_SERVIDOR` → la orden se marca **`rechazado`**.
  - `FALLO_RED` / otros → la orden se mantiene **`pendiente`** para reintento.
- `estadisticas()` y `reiniciar()` para pruebas.

La configuración del SW es independiente: `App.configurarMockServidor(config)` envía el mensaje `TECHFIX_CONFIG_MOCK`.

## ⚠️ Brechas restantes

1. **RN-01, RN-02 y RN-03.** No están definidas en ningún documento del repositorio ni implementadas; `business-logic.js` sólo cubre RN-04…RN-07.
2. **Sin backend real.** El "servidor" es el mock configurable; cuando exista un API real, basta con sustituir `TechFixMockServidor.enviarOperacion` manteniendo el contrato de promesas.
3. **Sin `package.json`, tests automatizados ni lint** dentro del repositorio (la verificación se hizo con `node --check` y pruebas manuales en navegador).
4. **Alcance avanzado de `contexto.md` pendiente:** `offline.html`, `404.html`, `robots.txt`, `.gitignore`, `CHANGELOG.md`; manifest con screenshots/shortcuts/share_target/file_handlers; router SPA con History API, 404 y lazy loading; banner de actualización del SW.

## 🧪 Verificación realizada (07/12/2026)

- Los 10 archivos JS pasan `node --check`; sin `async/await` real y sin dependencias externas.
- La app carga sin errores de consola; el SW queda activo y controlando la página.
- Precache offline con todos los módulos: `index.html`, `app.js`, `business-logic.js`, `recepcion-helper.js`, `db-helper.js`, `main.css`, etc.
- Asistente de Recepción, ruta manual: municipio/colonia/calle/nota + foto de fachada, datos del cliente y foto del equipo; cotización de $2,750.00 con anticipo de $900.00; la orden se persiste con `direccionManual`, `fotoFachadaBase64`, fotos del equipo, se sincroniza y queda bloqueada.
- Asistente de Recepción, ruta GPS con posición simulada: aviso de pre-permiso, cancelación, confirmación y visualización de latitud, longitud y precisión.
- Aviso ético de cámara mostrado y cancelado sin activar el hardware.
- Panel de Taller: RN-06 bloquea la entrega con saldo pendiente y sin prueba funcional; el cambio a `diagnóstico` se sincroniza y escribe bitácora.
- Métricas: totales por estatus, ranking de fallas y resumen de cobranza correctos.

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

En la UI: abre **Cotizador**, pulsa "Cargar catálogo demo" si el catálogo está vacío, selecciona un servicio y registra una orden. Aparecerá en **Órdenes** (Panel de Taller) y en las métricas de **Taller**.

## 🏁 Conclusión

El alcance PWA + Módulos 1–4 queda funcional de extremo a extremo sin servidor externo: caché, persistencia, cámara, GPS con Plan B, sincronización con estados `pendiente`/`sincronizado`/`rechazado`, lógica de negocio, recepción fusionada con cotización, panel de taller y métricas. El proyecto queda aproximadamente en un **90 %**, con el trabajo restante concentrado en RN-01…RN-03, backend real y tooling de calidad.
