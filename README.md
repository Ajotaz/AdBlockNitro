<!--
  ╔═══════════════════════════════════════════════════════════════╗
  ║  AdBlockNitro v1.2.13                                          ║
  ║  Copyright (c) 2026 Ajotaz — https://ajotaz.com             ║
  ║  Contact: contact@ajotaz.com                                  ║
  ║  GitHub: https://github.com/Ajotaz/AdBlockNitro              ║
  ║  Licensed under the AdBlockNitro License Agreement.          ║
  ║  See LICENSE for full terms.                                  ║
  ╚═══════════════════════════════════════════════════════════════╝
-->

<div align="center">

# ⚡ AdBlockNitro

**Navega sin anuncios. A velocidad Nitro.**

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Disponible%20pronto-4285F4?logo=googlechrome&logoColor=white&style=for-the-badge)](https://chrome.google.com/webstore)
[![Versión](https://img.shields.io/badge/versión-1.2.13-0e5cc?style=for-the-badge)](https://github.com/Ajotaz/AdBlockNitro/releases)
[![Licencia](https://img.shields.io/badge/licencia-Comercial%20%7C%20Pago%20para%20Distribuir-ff4d6d?style=for-the-badge)](LICENSE)
[![Manifest](https://img.shields.io/badge/Manifest-V3-1e293b?style=for-the-badge&logo=googlechrome)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Autor](https://img.shields.io/badge/by-Ajotaz-00e5cc?style=for-the-badge)](https://ajotaz.com)

</div>

---

Bloqueador de publicidad ligero, rápido y respetuoso con tu privacidad para **Google Chrome** (Manifest V3). Diseñado por [Ajotaz](https://ajotaz.com) para bloquear anuncios intrusivos sin romper las aplicaciones web que usas a diario.

---

## 🚀 Instalación

1. Abre Chrome y ve a `chrome://extensions/`
2. Activa **"Modo de desarrollador"** (esquina superior derecha)
3. Haz clic en **"Cargar descomprimida"**
4. Selecciona la carpeta de la extensión

---

## ✨ Características

| Característica | Descripción |
|---|---|
| ⚡ **Bloqueo en red** | `declarativeNetRequest` intercepta requests antes de que lleguen al navegador |
| 🛡️ **Bloqueo en DOM** | `content.js` + `inject.css` eliminan elementos de anuncios en tiempo real |
| 🔒 **Neutralización de APIs** | `injected.js` desactiva APIs de publicidad antes de que los scripts del sitio las usen |
| 🎛️ **3 modos de operación** | Estricto / Relajado / Custom (hoy cambian el filtrado DOM; el de red está pendiente, ver backlog) |
| 📋 **Listas blanca y negra** | Permite o bloquea sitios específicos; afecta a la red (reglas dinámicas) y al DOM |
| 🍪 **Banners de cookies** | Opción **desactivada por defecto**: solo oculta la interfaz, no acepta nada |
| 📊 **Estadísticas reales** | Cuenta bloqueos de red (DNR) y de DOM por separado |
| 🗂️ **Listas mantenibles** | Ruleset generado desde EasyList + EasyPrivacy (**61 364 reglas**, presupuesto propio de 60 000; Chrome admite 300 554) + CSS cosmético |
| 🧠 **Capa MAIN** | `injected.js` corre en el mundo de la página, registrado en caliente solo donde toca bloquear |
| 🔴 **Toggle de activación** | Activa o desactiva la extensión sin necesidad de desinstalar |
| 📊 **Estadísticas en vivo** | Contador de anuncios y dominios bloqueados |
| ▶️ **Recuperación del reproductor** | Si el vídeo entra en `error` por un corte de red, lo revive y vuelve al mismo minuto (medido: ~8 s) |
| ⬇️ **Precarga de vídeo** | Guarda 5/10/20 min por delante en la caché HTTP. Apagada por defecto |
| 🧹 **Liberar buffer ya visto** | Recorta lo reproducido y conserva 60 s, para ahorrar RAM. Apagada por defecto |
| 🔐 **Guarda de DRM** | Con `mediaKeys` no recarga el medio (rompería la licencia): solo pausa y reanuda |
| 🎚️ **Funciones de vídeo por sitio** | Se desactivan por dominio desde la tarjeta «Sitio actual» |
| 📡 **Aviso de conexión** | `netwatch.js` mide el silencio de cada WebSocket y, si pasa de lo normal (2,5× su cadencia, mínimo 3 s), lo dice en el popup con un botón para recargar. No reconecta: el servidor rechaza el re-join (ADR-018) |

---

## 🎯 Capas de bloqueo

```
┌─────────────────────────────────────────┐
│ 1. RED ── declarativeNetRequest         │ ← Bloquea requests
├─────────────────────────────────────────┤
│ 2. DOM ── content.js + inject.css       │ ← Elimina elementos
├─────────────────────────────────────────┤
│ 3. API ── injected.js                   │ ← Neutraliza APIs globales
├─────────────────────────────────────────┤
│ 4. VÍDEO ── player.js                   │ ← Vigila el reproductor
└─────────────────────────────────────────┘
```

---

## 🛠️ Configuración

Haz clic en el icono de **⚙️ ajustes** dentro del popup para abrir el panel de configuración:

- **Sitios protegidos (blacklist)** — La extensión siempre estará activa en estos dominios
- **Sitios permitidos (whitelist)** — La extensión se desactivará completamente en estos dominios

> 💡 **Consejo:** Si una web deja de funcionar correctamente, añade su dominio a la lista de sitios permitidos: se desactiva la red, el DOM y la capa MAIN para ese dominio.

---

## 📁 Estructura del proyecto

```
AdBlockNitro/
├── manifest.json              # Manifest V3
├── rules.json                 # Ruleset curado a mano (92 reglas)
├── rules/
│   ├── generated.json         # GENERADO desde EasyList + EasyPrivacy (no editar)
│   ├── host-map.json          # GENERADO: id → host, para las estadísticas
│   ├── cosmetic.css           # GENERADO: ocultado cosmético conservador
│   └── LISTS-NOTICE.md        # Atribución y licencia (CC BY-SA 3.0)
├── background.js              # Service worker: estado, modos, estadísticas, listas
├── content.js                 # Content script: limpieza del DOM
├── injected.js                # Script inyectado: neutralización de APIs
├── snippets.js                # Motor de snippets en MAIN (ADR-013)
├── player.js                  # Recuperación, buffer y precarga de vídeo (MAIN)
├── inject.css                 # CSS de ocultación de anuncios
├── popup.html                 # Interfaz del popup
├── popup.css                  # Estilos del popup
├── popup.js                   # Lógica del popup
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── README.md
├── CONTRIBUTING.md
├── LICENSE
└── .gitignore
```

---

## 🔐 Permisos

Permisos solicitados y por qué:

| Permiso | Uso |
|---|---|
| `declarativeNetRequest` | Bloqueo de requests a dominios de publicidad |
| `declarativeNetRequestWithHostAccess` | Acceso a hosts para reglas de red |
| `scripting` | Registrar el script de mundo MAIN solo en los sitios donde debe bloquear |
| `declarativeNetRequestFeedback` | Leer las reglas que han coincidido, para contar bloqueos reales |
| `storage` | Almacenamiento de preferencias y estadísticas |
| `host_permissions: <all_urls>` | Necesario para bloquear en cualquier web; también es lo que permite leer la URL de la pestaña activa |

**No requiere** permisos de historial ni de cookies, y no envía datos a ningún servidor. Requiere Chrome 111 o superior (`world: "MAIN"` en scripts registrados).

---

## 🐛 Solución de problemas

| Problema | Solución |
|---|---|
| Una web concreta no funciona (login social, captcha, reproductor) | Añádela a **Sitios permitidos**: la extensión deja de actuar en ese dominio (red + DOM + MAIN) |
| El toggle de activación no hace nada | Recarga la página activa después de cambiar el estado |
| No se bloquean ciertos anuncios | Cambia al modo **Estricto** o añade el dominio a la **blacklist** |

---

## 🤝 Contribuir

¡Las contribuciones son bienvenidas! Consulta [CONTRIBUTING.md](CONTRIBUTING.md) para más información.

---

## 📄 Licencia

**Este software está protegido por una licencia comercial.**

- ✅ **Uso personal:** Gratuito
- ❌ **Distribución:** Requiere pago y autorización previa
- ❌ **Uso comercial:** Requiere licencia de pago
- ❌ **Modificación y redistribución:** Prohibida sin autorización

Consulta el archivo [LICENSE](LICENSE) para los términos completos.

Para licencias comerciales, distribución o consultas de uso empresarial: **contact@ajotaz.com**

---

<div align="center">

**AdBlockNitro** — Navega sin anuncios. A velocidad Nitro. ⚡

Made with 💚 by [Ajotaz](https://ajotaz.com)

</div>
