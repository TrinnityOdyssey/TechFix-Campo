# CONTEXTO DEL PROYECTO

Estoy desarrollando "TechFix Campo", una PWA offline-first para técnicos de soporte que trabajan en zonas sin internet. Es un proyecto universitario de 4 integrantes. Yo soy el **Integrante 1** y mi responsabilidad es:

**Arquitectura Base, Cache API e Instalabilidad:**
- App Shell responsivo completo
- manifest.json con detección y guía manual para iOS
- Estrategias de caché diferenciadas (Cache First con TTL para catálogo, Network First para órdenes)
- Control de cuota FIFO
- Instalabilidad en Android (beforeinstallprompt) e iOS (guía manual)
- Service Worker robusto con manejo de actualizaciones
- Comunicación SW ↔ página vía postMessage
- Fallback de sincronización para iOS (que no soporta Background Sync)

# RESTRICCIONES TÉCNICAS NO NEGOCIABLES

1. **100% JavaScript Vanilla** — PROHIBIDO React, Vue, Angular, Workbox, Dexie, PouchDB, idb, o cualquier librería/framework
2. **CERO `async/await`** — Toda asincronía debe usar `new Promise()`, `.then()`, `.catch()`, `Promise.all()`
3. **Rutas relativas** (`./`) — Todo debe funcionar en GitHub Pages bajo HTTPS
4. **Sin dependencias externas** — Ni CDN, ni npm, ni nada
5. **Compatible con:** Chrome (Android), Safari (iOS), Firefox, Edge

# ESTRUCTURA DE ARCHIVOS ESPERADA

```
techfix-campo/
├── index.html
├── manifest.json
├── sw.js
├── offline.html                    ← Página fallback cuando está offline
├── 404.html                        ← Página de error 404
├── README.md                       ← Documentación completa
├── CHANGELOG.md                    ← Historial de versiones
├── .gitignore
├── robots.txt
├── styles/
│   ├── main.css                    ← Design system completo
│   ├── components.css              ← Componentes reutilizables
│   ├── utilities.css               ← Clases utilitarias
│   └── responsive.css              ← Media queries
├── assets/
│   ├── icons/
│   │   ├── icon-192.png
│   │   ├── icon-512.png
│   │   ├── icon-maskable-192.png
│   │   ├── icon-maskable-512.png
│   │   ├── icon-monochrome-96.png
│   │   ├── favicon-16.png
│   │   ├── favicon-32.png
│   │   ├── favicon.ico
│   │   └── apple-touch-icon.png
│   └── screenshots/
│       ├── desktop-wide.png
│       └── mobile-narrow.png
└── js/
    ├── app.js                      ← Orquestador con router SPA
    ├── router.js                   ← Sistema de enrutamiento propio
    ├── state.js                    ← Estado global manejado
    ├── event-bus.js                ← Sistema de eventos personalizado
    ├── install-helper.js           ← Instalabilidad multi-navegador
    ├── sw-update-helper.js         ← Detección de updates del SW
    ├── toast.js                    ← Sistema de notificaciones toast
    └── performance.js              ← Monitoreo de performance
```

# ESPECIFICACIONES DETALLADAS POR ARCHIVO

## 1. `manifest.json` — COMPLETO Y PROFESIONAL

Debe incluir:
- `name`, `short_name`, `description`
- `start_url: "./index.html"`, `scope: "./"`
- `display: "standalone"` + `display_override: ["standalone", "minimal-ui", "browser"]`
- `theme_color`, `background_color`
- `lang: "es-MX"`, `dir: "ltr"`
- `categories: ["business", "productivity", "utilities"]`
- `icons` con 3 propósitos diferentes:
  - `"any"` para iconos estándar (192, 512)
  - `"maskable"` para iconos adaptables (192, 512)
  - `"monochrome"` para notificaciones (96)
- `screenshots` con `form_factor: "wide"` y `"narrow"`
- `shortcuts` con al menos 3 accesos directos:
  - "Nueva Orden" → `./index.html?view=recepcion&action=nueva`
  - "Mis Órdenes" → `./index.html?view=ordenes`
  - "Panel Taller" → `./index.html?view=taller`
- `share_target` para recibir datos compartidos
- `file_handlers` para manejar archivos
- `handle_links: "preferred"`
- `edge_side_panel` (opcional)
- `protocol_handlers` para esquemas personalizados `web+techfix://`

## 2. `index.html` — APP SHELL COMPLETO

Debe incluir:
- **Meta tags completos:**
  - Charset, viewport con `viewport-fit=cover`
  - `theme-color` con `media` para dark mode
  - `description`, `author`, `keywords`
  - `robots` con `index, follow`
  - `format-detection` para iOS
- **Open Graph tags** (og:title, og:description, og:image, og:url, og:type)
- **Twitter Card tags** (twitter:card, twitter:title, etc.)
- **Meta de app móvil** (apple-mobile-web-app-*, mobile-web-app-capable)
- **Preload/Preconnect** de recursos críticos:
  - `<link rel="preconnect" href=".">`
  - `<link rel="preload" href="./styles/main.css" as="style">`
  - `<link rel="preload" href="./js/app.js" as="script">`
- **Favicon completo:**
  - `<link rel="icon" type="image/png" sizes="32x32" href="./assets/icons/favicon-32.png">`
  - `<link rel="icon" type="image/png" sizes="16x16" href="./assets/icons/favicon-16.png">`
  - `<link rel="shortcut icon" href="./assets/icons/favicon.ico">`
  - `<link rel="apple-touch-icon" href="./assets/icons/apple-touch-icon.png">`
- **PWA Manifest** con `<link rel="manifest">`
- **Estructura HTML semántica** con ARIA completo:
  - `<header role="banner">`
  - `<nav role="navigation" aria-label="Principal">`
  - `<main role="main">`
  - `<footer role="contentinfo">`
  - Skip link para accesibilidad (`<a href="#main-content" class="skip-link">`)
- **Skeleton screen** en lugar de spinner (mejor UX)
- **Modal de Pre-Permiso UX** accesible (focus trap, escape key, aria-modal)
- **Toast container** con `aria-live="polite"` y `aria-atomic="true"`
- **Banner de actualización del SW** (cuando hay nueva versión disponible)
- **Indicador de estado online/offline** con icono y texto
- **Noscript fallback** con mensaje claro
- **Carga de scripts** con `defer` donde sea posible
- **Registro del SW** con detección de actualizaciones
- **Escucha de mensajes del SW** vía `navigator.serviceWorker.addEventListener('message')`
- **CustomEvent `sw-message`** para comunicación interna

## 3. `sw.js` — SERVICE WORKER ROBUSTO

Debe implementar:

### Estrategias de caché (4 tipos):
1. **Cache First** → App Shell (HTML, CSS, JS, iconos)
2. **Cache First con TTL** → Catálogo (12h) usando header `x-sw-timestamp`
3. **Network First con fallback** → Órdenes e historial
4. **Stale While Revalidate** → Imágenes y fuentes

### Funcionalidades avanzadas:
- **Versionado de cachés** con constante `CACHE_VERSION`
- **3 cachés separadas:** shell, catalog, history
- **Limpieza inteligente en `activate`:**
  - Borrar cachés con versión vieja
  - Respetar límite de almacenamiento del navegador
- **`skipWaiting()` + `clients.claim()`** para activación inmediata
- **`navigationPreload`** si está disponible
- **Manejo de imágenes** con estrategia propia
- **Retry logic** con exponential backoff para fetches fallidos
- **Queue management** para requests en cola
- **Background Sync** con tag `'sync-outbox'`
- **Periodic Background Sync** (si está disponible) con tag `'periodic-sync'`
- **Push notifications** (estructura lista, aunque no se usen)
- **postMessage** a todos los clientes activos
- **Broadcast Channel API** para comunicación entre pestañas
- **Manejo de errores** con try/catch en todos los event listeners
- **Cache size limit** (no solo FIFO por cantidad, sino por tamaño en MB)
- **Detección de CORS** y manejo apropiado
- **Offline fallback** → servir `offline.html` cuando falla la navegación
- **404 fallback** → servir `404.html` cuando falla un recurso
- **Message handler** para recibir comandos de la página:
  - `SKIP_WAITING` → forzar actualización
  - `CLEAR_CACHE` → limpiar cachés
  - `FORCE_SYNC` → forzar sincronización
  - `GET_CACHE_STATUS` → reportar estado de cachés

### Estructura del código:
- Constantes al inicio (versiones, nombres, TTLs, límites)
- Funciones helper puras (isAppShell, isCatalog, etc.)
- Funciones de estrategia reutilizables
- Event listeners al final
- Comentarios JSDoc en funciones públicas

## 4. `offline.html` y `404.html`

- Páginas estáticas completas con estilos inline (no dependen de CSS externo)
- Diseño amigable con icono y mensaje claro
- Botón de reintentar (offline) o volver al inicio (404)
- Accesibles y responsivas
- Con meta tags mínimos para PWA

## 5. `styles/` — DESIGN SYSTEM COMPLETO

### `main.css`:
- Reset moderno (box-sizing, margin/padding 0)
- Variables CSS completas (colores, espaciados, tipografía, sombras, radios)
- Soporte dark mode con `@media (prefers-color-scheme: dark)`
- Soporte reduced motion con `@media (prefers-reduced-motion: reduce)`
- Tipografía con sistema fluido (clamp)
- Focus states accesibles (`:focus-visible`)
- Scrollbar personalizado
- Selection styling

### `components.css`:
- Botones (primary, secondary, success, danger, warning, ghost, icon-only)
- Cards (default, elevated, outlined)
- Forms (inputs, selects, textareas, checkboxes, radios)
- Modals (con backdrop, animaciones)
- Toasts (success, error, warning, info)
- Badges (status, count)
- Loading states (spinner, skeleton, progress bar)
- Navigation (tabs, breadcrumbs)
- Tables (responsive, sortable)
- Alerts (info, success, warning, error)

### `utilities.css`:
- Spacing (margin, padding con escala consistente)
- Typography (sizes, weights, alignments)
- Display (flex, grid helpers)
- Colors (text, background)
- Borders, shadows
- Visibility (hidden, sr-only para accesibilidad)

### `responsive.css`:
- Mobile-first approach
- Breakpoints: 480px, 768px, 1024px, 1280px
- Safe areas para notch (env(safe-area-inset-*))
- Print styles

## 6. `js/app.js` — ORQUESTADOR CON ROUTER SPA

Debe incluir:
- **Router propio** (sin frameworks) con:
  - Rutas: `/recepcion`, `/ordenes`, `/taller`
  - Soporte para query params (`?view=recepcion&action=nueva`)
  - History API (pushState, replaceState)
  - Back/forward del navegador funcionando
  - 404 handler
- **Estado global** manejado (patrón pub/sub)
- **Lazy loading** de vistas (cargar módulos solo cuando se necesitan)
- **Error boundaries** (capturar errores de rendering)
- **Inicialización ordenada:**
  1. Verificar soporte del navegador
  2. Inicializar estado
  3. Registrar Service Worker
  4. Configurar router
  5. Renderizar vista inicial
  6. Configurar listeners de online/offline
  7. Escuchar mensajes del SW
- **Detección de actualización del SW:**
  - Cuando hay nuevo SW esperando, mostrar banner
  - Botón "Actualizar ahora" que llama `skipWaiting()`
  - Recargar página después de la actualización
- **Fallback para iOS** sin Background Sync:
  - Escuchar `window.addEventListener('online')`
  - Solo si `!('SyncManager' in window)`
  - Llamar a `DBHelper.syncOutbox()` manualmente

## 7. `js/install-helper.js` — INSTALABILIDAD MULTI-NAVEGADOR

Debe detectar y guiar en:
- **Chrome/Edge (Android y Desktop):** `beforeinstallprompt`
- **Firefox:** mensaje de "Agregar a pantalla de inicio" manual
- **Safari iOS:** instrucciones completas con iconos visuales
- **Samsung Internet:** detección específica
- **Opera:** detección específica

Funcionalidades:
- `isIOS()`, `isAndroid()`, `isFirefox()`, `isSamsung()`, `isOpera()`
- `isStandalone()` (detecta si ya está instalada)
- `getBrowser()` retorna nombre del navegador
- Banner de instalación elegante con animación
- localStorage para recordar si el usuario rechazó (no molestar por 7 días)
- Botón de cerrar con persistencia
- Evento `appinstalled` para confirmar instalación
- Tracking con CustomEvent para analytics

## 8. `js/sw-update-helper.js` — GESTIÓN DE ACTUALIZACIONES

- Detectar cuando hay nuevo SW esperando
- Mostrar banner no intrusivo
- Botón "Actualizar" que:
  1. Envía `SKIP_WAITING` al SW
  2. Escucha mensaje de confirmación
  3. Recarga la página
- Botón "Más tarde" que cierra el banner
- No mostrar si el usuario ya actualizó en esta sesión

## 9. `js/toast.js` — SISTEMA DE NOTIFICACIONES

- Cola de toasts (no sobrepone)
- Tipos: success, error, warning, info
- Duración configurable
- Animaciones de entrada/salida
- Accesible (aria-live, role="alert")
- Botón de cerrar manual
- Posicionamiento responsive (abajo-derecha en desktop, abajo-centro en móvil)
- API simple: `Toast.show(message, type, duration)`

## 10. `js/performance.js` — MONITOREO

- Medir tiempo de carga del App Shell
- Medir tiempo de activación del SW
- Medir hit/miss ratio de caché
- Reportar métricas vía CustomEvent
- No bloquear el hilo principal

## 11. `README.md` — DOCUMENTACIÓN PROFESIONAL

Debe incluir:
- Badge de PWA, Lighthouse score
- Descripción del proyecto
- Problema que resuelve
- Capturas de pantalla
- Equipo (4 integrantes con roles)
- Arquitectura (diagrama ASCII)
- Estructura de archivos
- Object Stores de IndexedDB
- Estrategias de caché (tabla)
- Reglas de negocio (RN-01 a RN-07)
- Cómo instalar localmente
- Cómo desplegar en GitHub Pages
- Cómo probar offline
- Compatibilidad de navegadores (tabla)
- Licencia

## 12. Archivos adicionales

- `.gitignore` completo (node_modules, .DS_Store, Thumbs.db, etc.)
- `robots.txt` permitiendo todo
- `CHANGELOG.md` con formato Keep a Changelog

# CRITERIOS DE CALIDAD

1. **Lighthouse score 100** en Performance, Accessibility, Best Practices, SEO, PWA
2. **0 errores en consola** en Chrome DevTools
3. **Funciona 100% offline** después de la primera carga
4. **Instalable** en Android y con guía en iOS
5. **Accesible** (WCAG 2.1 AA mínimo)
6. **Responsivo** desde 320px hasta 1920px
7. **Código limpio** con comentarios JSDoc
8. **Sin dependencias externas**
9. **Rutas relativas** en todos lados
10. **HTTPS-ready** para GitHub Pages

# FORMATO DE ENTREGA

- Entrega cada archivo COMPLETO, no snippets
- Incluye comentarios explicativos en el código
- Usa JSDoc para documentar funciones públicas
- Separa responsabilidades claramente
- Código listo para copiar y pegar, sin placeholders tipo "// TODO"
- Si necesitas crear iconos/screenshots, describe qué deben contener para que yo los genere en Figma

# COMIENZA AHORA

Genera TODOS los archivos en el orden de la estructura. Empieza con los más críticos:
1. manifest.json
2. index.html
3. sw.js
4. styles/main.css + components.css + utilities.css + responsive.css
5. js/app.js + router.js + state.js + event-bus.js
6. js/install-helper.js + sw-update-helper.js + toast.js + performance.js
7. offline.html + 404.html
8. README.md + CHANGELOG.md + .gitignore + robots.txt

Quiero código PRODUCCIÓN-READY, no prototipos.