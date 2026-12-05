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
├── styles/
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
| Catálogo de servicios / técnicos | Cache First + TTL | 12 horas (`x-sw-timestamp`) |
| Historial de órdenes | Network First + Fallback | FIFO 25 registros |

## 📱 Instalación
- **Android/Chrome**: banner automático vía `beforeinstallprompt`
- **iOS/Safari**: guía manual "Compartir → Agregar a inicio"

## 🚀 Despliegue
GitHub Pages: `https://<usuario>.github.io/techfix-campo/`

## 📜 Reglas de Negocio Implementadas
RN-01 a RN-07 (ver documentación del módulo correspondiente).