# 📊 Estado actual del proyecto — TechFix Campo

**Fecha:** 07/12/2026
**Rama:** `develop` (commit local `65500b1`, 1 commit ahead de `origin/develop`)
**Working tree:** cambios sin commitear (cámara, RN-01…RN-03, recepción completa y este documento)
**Historial reciente:** `65500b1` Estado actualizado (local, sin push) · `0dc096d` ajustes finales y documentación · `bb416dd` Módulo 4 · `ca6b5f0` Merge PR #3 (`feature/sync-geo`)

> Este documento resume el estado real del código frente a lo descrito en `README.md` y `contexto.md`.
> Última verificación: 07/12/2026 en navegador Chromium con servidor local (`python -m http.server`): **0 errores y 0 advertencias en consola**, SW activo y controlando la página, **9 archivos JS pasan `node --check`**. Se verificó además el desmonte de la cámara al cambiar de vista y el flujo completo de recepción.

## ✅ Verificado y funcional

| Módulo | Estado | Detalle |
|---|---|---|
| **App Shell / PWA** (Integrante 1) | 🟢 Completo básico | `index.html`, `manifest.json`, iconos 192/512 + apple-touch, `.nojekyll`, meta iOS. |
| **Service Worker** (Integrante 1) | 🟢 Completo | `sw.js`: precache del shell (incluye `business-logic.js`), Cache First, TTL 12 h/24 h con `x-sw-timestamp`, Network First + fallback, FIFO 25 y poda por cuota, Background Sync y mensajes. |
| **Instalabilidad** (Integrante 1) | 🟢 Completo | `js/install-helper.js`: `beforeinstallprompt`, banner propio, guía manual iOS. |
| **IndexedDB** (Integrante 2) | 🟢 Completo | `js/db-helper.js` (v2): 4 stores, índices, transacciones promisificadas (resuelven en `tx.oncomplete`), snapshot `recepcionOriginal`, bitácora atómica, `verificarGarantiaPorSerie`. |
| **Cámara** (Integrante 3) | 🟢 Completo | `js/camera-helper.js`: API `TechFixCamara` con `montar()`/`ocultar()`; la sección vive sólo dentro del apartado de evidencia, se desmonta al cambiar de vista y detiene **todos** los tracks, limpia `srcObject`/preview y temporizadores. Captura RN-02: JPEG 800 px / calidad 0.7; emite `techfix-foto`. |
| **GPS / visita** (Integrante 3) | 🟢 Completo | `js/geo-helper.js`: Haversine, `validarVisitaDomiciliaria` con regla `accuracy <= 50` y `distancia > 200`, nota aclaratoria obligatoria, simulador de GPS. `js/visita-helper.js` monta pre-permiso, discrepancia y Plan B, y emite `techfix-visita`. |
| **Sincronización** (Integrante 3) | 🟢 Completo | `DBHelper.syncOutbox()` contra `js/mock-server.js`; listener `sync` en `sw.js` con `SYNC_STARTED/COMPLETED/ERROR`; fallback `online` en `app.js` para iOS. Desde 07/12 también se sincroniza automáticamente al guardar una orden o cambiar un estatus (inmediato si hay red; Background Sync si está offline). |
| **Orquestador** (Integrante 1/4) | 🟢 Completo para el alcance | `js/app.js`: registro SW, toasts, navegación Recepción/Órdenes/Cotizador/Taller, montaje/desmonte de cámara y visita, suscripción a `techfix-foto`/`techfix-visita`, configuración del mock y sync manual/nativo. |
| **Lógica de negocio** (Integrante 4) | 🟢 Completo | `js/business-logic.js`: RN-01 (1..3 fotos en vivo), RN-02 (canvas 800 px / JPEG 0.7), RN-03 (visita a domicilio, nota/Plan B), RN-04 (garantía < 30 días), RN-05 (anticipo 30% en total > $1,500), RN-06 (bloqueo de entrega), RN-07 (recepción inmutable) y métricas. |
| **Recepción completa** | 🟢 Completo | `js/app.js`: cliente/domicilio, tipo de recepción, datos de equipo, 1..3 fotos, visita RN-03, RN-04/RN-05 y guardado vía `DBHelper.guardarNuevaOrden` con sync inmediato o Background Sync. |
| **Vistas de Órdenes y Taller** (Integrante 4) | 🟢 Completo | Cotizador (catálogo, garantía, anticipo, alta rápida de orden), Panel de Taller (filtros, cambio de estatus, liquidación) y Tablero de Métricas (KPIs, ranking de fallas, cobranza). |

## 🔁 Servidor simulado (sin backend)

`js/mock-server.js` expone `TechFixMockServidor` en la página **y** en el Service Worker:

- `configurar({ latenciaMs, modo, tasaFallo, rechazarFolios, rechazarTipos })` — `modo`: `exito` | `fallo_red` | `rechazo`.
- `enviarOperacion(operacion)` devuelve una promesa con `{ ok, idServidor, ... }` o un `Error` con `codigo`:
  - `RECHAZADO_SERVIDOR` → la orden se marca **`rechazado`**.
  - `FALLO_RED` / otros → la orden se mantiene **`pendiente`** para reintento.
- `estadisticas()` y `reiniciar()` para pruebas.

La configuración del SW es independiente: `App.configurarMockServidor(config)` envía el mensaje `TECHFIX_CONFIG_MOCK`.

## ⚠️ Brechas restantes

1. **Sin backend real.** El "servidor" es el mock configurable; cuando exista un API real, basta con sustituir `TechFixMockServidor.enviarOperacion` manteniendo el contrato de promesas.
2. **Sin `package.json`, tests automatizados ni lint** dentro del repositorio (la verificación se hizo con `node --check`, arneses temporales y pruebas manuales en navegador).
3. **Alcance avanzado de `contexto.md` pendiente:** `offline.html`, `404.html`, `robots.txt`, `.gitignore`, `CHANGELOG.md`; manifest con screenshots/shortcuts/share_target/file_handlers; router SPA con History API, 404 y lazy loading; banner de actualización del SW.

## 🧪 Verificación realizada (07/12/2026)

- Los 9 archivos JS pasan `node --check`; sin `async/await` real y sin dependencias externas.
- La app carga sin errores de consola; el SW queda activo y controlando la página.
- Precache offline con todos los módulos: `index.html`, `app.js`, `business-logic.js`, `db-helper.js`, `main.css`, etc.
- Cotizador: catálogo demo (7 servicios, incluye «Recepción a Domicilio»), cotización de $2,750.00 con anticipo mínimo de $825.00, registro de orden y sincronización automática → estado `sincronizado` y recepción bloqueada.
- Panel de Taller: RN-06 bloquea la entrega con saldo de $830.00 y sin prueba funcional; el cambio a `diagnóstico` se sincroniza y escribe bitácora.
- Métricas: totales por estatus, ranking de fallas y resumen de cobranza correctos.
- Visita a domicilio con GPS simulado: resultado `VISITA_CONFORME`.
- Revisión adicional 07/12: navegación con 4 vistas (Recepción, Órdenes, Cotizador, Taller); cotización OLED de $2,750.00 con anticipo mínimo de $825.00; orden `TF-CONF-1` registrada, sincronizada y con `originalReceptionLocked = true`; RN-06 bloqueó la entrega con saldo de $830.00 y sin prueba funcional; precache del shell con 15 entradas (incluye `business-logic.js`).
- Cámara: en Recepción queda montada dentro de `#camara-recepcion-container`; al pasar a Órdenes, Cotizador o Taller el nodo se desmonta del DOM (`montada = false`) y no hay tracks activos.
- RN-01/RN-02/RN-03: arnés con IndexedDB simulado validó 1 foto válida, error con 0 y con 4 fotos, rechazo de foto de 1000 px, rechazo por discrepancia sin nota, aceptación con nota y con Plan B; el registro rápido del Cotizador sigue válido sin fotos.
- Recepción completa en navegador: cliente, serie, falla, servicio y 1 foto simulada → orden `origenRegistro='recepcion'` guardada con 1 foto y estado `sincronizado`; Cotizador y Taller siguen funcionando sin errores de consola.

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

En la UI:
1. Abre **Recepción**, llena cliente/domicilio, equipo y falla.
2. Pulsa «Permitir acceso a cámara», acepta el aviso (explica que las fotos protegen el estado estético), enciende la cámara y captura de 1 a 3 fotos. Cada foto se comprime a 800 px / JPEG 0.7 y aparece en la lista.
3. Si elegiste «Recepción a Domicilio», captura lat/long del domicilio y valida con GPS (pre-permiso → nota aclaratoria si hay discrepancia) o usa el Plan B con calle y colonia.
4. Marca «Offline» en DevTools, registra la recepción: queda en `outbox_ordenes` con estado `pendiente`. Vuelve «Online»: se sincroniza sola (Background Sync si existe, fallback `online` en iOS) y aparece en **Órdenes** y **Taller**.
5. El formulario rápido del **Cotizador** sigue disponible para pruebas de RN-04/RN-05 sin fotos.

## 🏁 Conclusión

El alcance PWA + Módulos 1–4 queda funcional de extremo a extremo sin servidor externo: caché, persistencia, cámara montada/desmontada por evidencia, fotos RN-01/RN-02, visita RN-03 con Plan B, recepción completa, sincronización con estados `pendiente`/`sincronizado`/`rechazado`, cotizador, panel de taller y métricas. El proyecto queda aproximadamente en un **95 %**; restan backend real, tooling de calidad y el alcance avanzado descrito en `contexto.md`.
