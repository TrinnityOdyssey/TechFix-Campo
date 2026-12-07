# 📊 Estado actual del proyecto — TechFix Campo

**Fecha:** 07/12/2026
**Rama:** `develop` (sincronizada con `origin/develop`)
**Último commit:** `0dc096d` Correciones y revisiones finales
**Working tree:** limpio (sin cambios sin commitear)
**Historial reciente:** `0dc096d` ajustes finales y documentación · `bb416dd` Módulo 4 · `ca6b5f0` Merge PR #3 (`feature/sync-geo`) · `fc4cac4` geo completa · `4b3ea54` Merge PR #2 (`fix`)

> Este documento resume el estado real del código frente a lo descrito en `README.md` y `contexto.md`.
> Última verificación: 07/12/2026 en navegador Chromium con servidor local (`python -m http.server`): **0 errores y 0 advertencias en consola**, SW activo y controlando la página, **9 archivos JS pasan `node --check`**. README no cambió en el último pull; `contexto.md` se incorporó en `0dc096d`.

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

1. **RN-01, RN-02 y RN-03.** Se mencionan en `README.md` y `contexto.md`, pero no están definidas ni implementadas; `business-logic.js` cubre únicamente RN-04…RN-07.
2. **Recepción completa.** La vista Recepción sólo monta la validación de visita; todavía no guarda una orden completa con fotos y GPS. El alta de órdenes existe únicamente en el formulario rápido del Cotizador (sin evidencia fotográfica ni coordenadas).
3. **Sin backend real.** El "servidor" es el mock configurable; cuando exista un API real, basta con sustituir `TechFixMockServidor.enviarOperacion` manteniendo el contrato de promesas.
4. **Sin `package.json`, tests automatizados ni lint** dentro del repositorio (la verificación se hizo con `node --check` y pruebas manuales en navegador).
5. **Alcance avanzado de `contexto.md` pendiente:** `offline.html`, `404.html`, `robots.txt`, `.gitignore`, `CHANGELOG.md`; manifest con screenshots/shortcuts/share_target/file_handlers; router SPA con History API, 404 y lazy loading; banner de actualización del SW.

## 🧪 Verificación realizada (07/12/2026)

- Los 9 archivos JS pasan `node --check`; sin `async/await` real y sin dependencias externas.
- La app carga sin errores de consola; el SW queda activo y controlando la página.
- Precache offline con todos los módulos: `index.html`, `app.js`, `business-logic.js`, `db-helper.js`, `main.css`, etc.
- Cotizador: catálogo demo (6 servicios), cotización de $2,750.00 con anticipo mínimo de $825.00, registro de orden y sincronización automática → estado `sincronizado` y recepción bloqueada.
- Panel de Taller: RN-06 bloquea la entrega con saldo de $830.00 y sin prueba funcional; el cambio a `diagnóstico` se sincroniza y escribe bitácora.
- Métricas: totales por estatus, ranking de fallas y resumen de cobranza correctos.
- Visita a domicilio con GPS simulado: resultado `VISITA_CONFORME`.
- Revisión adicional 07/12: navegación con 4 vistas (Recepción, Órdenes, Cotizador, Taller); cotización OLED de $2,750.00 con anticipo mínimo de $825.00; orden `TF-CONF-1` registrada, sincronizada y con `originalReceptionLocked = true`; RN-06 bloqueó la entrega con saldo de $830.00 y sin prueba funcional; precache del shell con 15 entradas (incluye `business-logic.js`).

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

El alcance PWA + Módulos 1–4 queda funcional de extremo a extremo sin servidor externo: caché, persistencia, cámara, GPS con Plan B, sincronización con estados `pendiente`/`sincronizado`/`rechazado`, lógica de negocio, cotizador, panel de taller y métricas. El proyecto queda aproximadamente en un **85 %**, con el trabajo restante concentrado en la recepción completa, RN-01…RN-03 y tooling de calidad.
