# TechFix Campo 🛠️

PWA offline-first para recepción, diagnóstico y trazabilidad de reparaciones técnicas en sitio.

## 🎯 Problema que resuelve
Empresas de soporte técnico que operan en zonas con conectividad inestable necesitan:
- Documentar el estado físico de equipos al recibirlos (evitar disputas).
- Mantener órdenes funcionando sin internet.
- Validar visitas a domicilio con GPS.
- Sincronizar con el taller cuando vuelve la red.

## 👥 Equipo (4 integrantes)
| Integrante | Responsabilidad |
|---|---|
| **Xina Flores** | Arquitectura Base, Cache API, Instalabilidad |
| Integrante 2 | IndexedDB + Outbox Multi-Store |
| Integrante 3 | Background Sync + Módulos de Hardware |
| Integrante 4 | Lógica de Negocio + Cotizador + Panel |

## 🏗️ Arquitectura
techfix-campo/
├── index.html # App Shell
├── manifest.json # PWA manifest
├── sw.js # Service Worker
├── style/
│ └── main.css
├── assets/
│ ├── icons/ # 192x192, 512x512
│ └── screenshots/
└── js/
├── app.js # Orquestador principal
├── db-helper.js # Wrapper IndexedDB promisificado
├── camera-helper.js # Captura + compresión canvas
├── geo-helper.js # GPS + Plan B manual
└── install-helper.js # beforeinstallprompt + iOS


## 💾 Object Stores (IndexedDB)
- `catalogo_servicios` — tarifas y tiempos estimados
- `clientes_frecuentes` — caché local de clientes
- `outbox_ordenes` — cola de sincronización (pendiente/sincronizado/rechazado)
- `bitacora_taller` — historial de cambios de estatus

## 🗂️ Estrategias de Caché
| Recurso | Estrategia | TTL / Límite |
|---|---|---|
| App Shell (HTML, CSS, JS, iconos) | Cache First | Permanente (limpieza en activate) |
| Catálogo de servicios / tarifas / refacciones | Cache First + TTL | 12 horas (`x-sw-timestamp`) |
| Técnicos | Cache First + TTL | 24 horas (`x-sw-timestamp`) |
| Clientes | Cache First + TTL | 24 horas (`x-sw-timestamp`) + IndexedDB |
| Estatus de órdenes | Network First + Fallback | Fallback a caché |
| Historial de órdenes / bitácora | Network First + Fallback | FIFO 25 registros |
| Caché dinámica | FIFO + poda de cuota | Máximo 25 registros; poda `QuotaExceededError` |

## 📱 Instalación
- **Android/Chrome**: banner automático vía `beforeinstallprompt`
- **iOS/Safari**: guía manual "Compartir → Agregar a inicio"

## 🚀 Despliegue
GitHub Pages: `https://<usuario>.github.io/techfix-campo/`

## 📜 Reglas de Negocio
RN-01 a RN-07 son responsabilidad del Integrante 4. Integrante 1 no implementa lógica de negocio; Integrante 2 persiste órdenes, sync state, snapshot `recepcionOriginal`, bitácora y `verificarGarantiaPorSerie`, sin modificar el módulo del Integrante 4.

## 🧩 Puntos de integración reservados para Integrante 3

La arquitectura base, persistencia, caché, estilos, App Shell y rutas **no implementan** la función interna del Integrante 3; sólo dejan conectores listos.

### Background Sync / Sync + Fallback `online`

- `sw.js` conserva `importScripts('./js/db-helper.js')`.
- `app.js` escucha `navigator.serviceWorker.message` y republica eventos `sw-message`.
- Mensajes reservados en `app.js`: `SYNC_STARTED`, `SYNC_COMPLETED`, `SYNC_ERROR`.
- `app.js` `triggerManualSync()` llama a `window.DBHelper.syncOutbox()` **sólo si Integrante 3 lo registra**.
- `window.App.triggerManualSync` queda expuesto.
- Contrato `window.DBHelper.syncOutbox`: devolver una promesa; consumir con `.then()` / `.catch()`; **sin `async` / `await`**.
- `online` sólo llama al fallback cuando `!('SyncManager' in window)`.
- Safari/iOS usa este fallback si no existe `SyncManager`.
- `window.DBHelper` / `window.TechFixDB`.
- Persistencia disponible:
  - `obtenerOrdenesPendientes()`
  - `obtenerOrdenesPorEstadoSync(estado)`
  - `obtenerOrdenesPorEstado(estado)`
  - `actualizarEstadoSync(folioOrden, estado, detalleError)`
  - `actualizarEstatusOrden(folioOrden, nuevoEstatus, observacion, idTecnico)`
  - `ESTADOS_SYNC.PENDIENTE`
  - `ESTADOS_SYNC.SINCRONIZADO`
  - `ESTADOS_SYNC.RECHAZADO`
- `sw.js` `fetch`, `activate`, `install`, `message`, `cacheFirst`, `networkFirst`, `safeCachePut`, `trimCacheFIFO` siguen intactos; Integrante 3 puede añadir `sync` sin borrar listeners.
- `Promise.all()`, `new Promise()`, `.then()`, `.catch()`; no `async` / `await`.

### Cámara

- Módulo `js/camera-helper.js`.
- API `window.TechFixCamara`:
  - `iniciar(modo)`
  - `detener()`
  - `alternar()`
  - `capturar(opciones)`
  - `tienePermiso()`
  - `actualizarMensajeEstado(mensaje, tipo)`
- `iniciar('environment')` trasera.
- `iniciar('user')` frontal.
- `capturar({ calidad: 0.7, anchoMax: 800 })`.
- Salida `foto.base64`, `foto.dataUrl`, `foto.ancho`, `foto.alto`.
- `<video id="visor-camara" autoplay playsinline muted>`.
- `<canvas id="camera-canvas" hidden>`.
- `document.getElementById('camera-canvas')`.
- Pre-permiso:
  - `#aviso-permiso`
  - `#aviso-permiso-titulo`
  - `#aviso-permiso-descripcion`
  - `#btn-cancelar-permiso`
  - `#btn-confirmar-permiso`
- Estado `#camara-estado`.
- `window.App.showToast`.
- `track.stop()` disponible vía `window.TechFixCamara.detener()`.
- No pedir permisos al cargar; invocar sólo tras pre-permiso del usuario.

### GPS

- Módulo `js/geo-helper.js`.
- API `window.TechFixGeo`.
- `obtenerUbicacionActual(opciones)`.
- `consultarEstadoPermisoGeo()`.
- `traducirErrorGeolocalizacion(error)`.
- Salida `latitud`, `longitud`, `precisionMetros`, `timestamp`.
- La función no pide permiso por sí sola; el caller debe mostrar pre-permiso ético.
- Clientes disponibles en `clientes_frecuentes`; claves de domicilio previstas por el MD: `latitudDomicilio`, `longitudDomicilio`.
- Integrante 3 puede implementar `accuracy <= 50`, distancia `> 200m`, `ubicacion_discrepante`, nota aclaratoria, `Recepción a Domicilio`, y Plan B manual.

### Service Worker App Shell ya precacheado

- `js/camera-helper.js`
- `js/geo-helper.js`
- `js/app.js`
- `js/db-helper.js`
- `js/install-helper.js`
- `manifest.json`
- `style/main.css`
- iconos `192x192` y `512x512`
- `apple-touch-icon.png`
- `<video autoplay playsinline muted>` shell
- `<canvas hidden>` shell
- scope `./`, start `./index.html`.