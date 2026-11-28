# Changelog — AdBlockNitro

Todas las versiones notables de la extensión. Formato basado en
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versionado
[SemVer](https://semver.org/lang/es/).

Cada versión corresponde a un tag `vX.Y.Z` en este repositorio. El paquete instalable se
genera desde el árbol del tag (`manifest.json` en la raíz).

---

## [1.2.4] — 2026-11-28

Rescate de micro-cebos: el primer sitio real que nos bloqueaba con razón.

### Corregido
- **`shrinkme.click` detectaba el bloqueo** y sustituía el contenido por
  "Please disable Adblock to proceed to the destination page." El sitio inyecta un `div` de
  **5×5 px**, vacío, en `position:absolute`, con las clases `ad-banner` y `ad-box`, y un segundo
  después comprueba si sigue visible (`:visible`, `:hidden`, `.height()` de jQuery). Como nuestra hoja
  de estilos ocultaba `.ad-banner` y `.ad-box`, el cebo medía 0×0 y nos delataba.
- Ahora los **micro-cebos se dejan visibles** (ABN-041): se detectan por nombre de clase, tamaño
  declarado ≤ 12 px, estar vacíos y estar posicionados; se marcan con `data-abn-bait` y se fuerzan
  visibles con estilo inline `!important` (que gana a la hoja de estilos, incluso a una del propio
  sitio). Un cuadrado de 5 px no molesta a nadie y el sitio deja de vernos.

### Verificado
- Enlace real `https://shrinkme.click/F2X5`: con la extensión, cebo 5×5, cookie `ab=2` y **cero
  alertas**; sin extensión y ocultando el cebo a tiempo, aparece el muro y `ab=1` (control positivo).
- Nueva prueba `bait-micro.html` en el banco, con su control negativo.

---

## [1.2.3] — 2026-11-28

Muros anti-adblock y coherencia del ocultado con el estado.

### Añadido
- **Neutralización de muros anti-adblock** (ABN-033): detecta overlays de pantalla completa
  (`position` fixed/absolute, `z-index ≥ 1000`, ≥60 % del viewport, texto de adblock y ser el
  elemento superior en el centro) y los oculta restaurando el scroll.
- Prueba `legit-modal.html` en el banco: garantiza que un diálogo de login grande **no** se toca.

### Corregido
- **El CSS de ocultado seguía aplicándose con la extensión pausada o el sitio permitido** (ABN-040).
  Todo el ocultado va ahora bajo `html:not([data-abn-off])` y `content.js` pone ese atributo cuando
  el bloqueo no aplica. Afecta a `inject.css` y a los 3 000 selectores de `rules/cosmetic.css`.
- Si `content.js` no consigue el estado (service worker ocupado), ya **no** borra nodos ni neutraliza
  muros a ciegas: falla del lado seguro y deja actuar a la capa de red.

---

## [1.2.2] — 2026-11-28

Cobertura medida sobre un sitio real.

### Añadido
- 3 dominios de rastreo cosechados en `cuevana3v.pro` (`reichelcormier.bid`, `godsave.lgbt`,
  `bashirian.biz`), solo para `script`/`xhr`/`image`/`ping`.

### Documentado
- El ruleset curado se mantiene con un proceso reproducible de **cosecha → revisión → curación**:
  `tools/harvest-ad-domains.js` + `tools/annotate_coverage.py`. Descartado añadir la lista de hosts
  de StevenBlack: no cubría ninguno de los dominios rotativos observados.

---

## [1.2.1] — 2026-11-28

Hallazgos de la primera prueba contra un sitio real.

### Corregido
- **Los globals del defuser eran enumerables**: `Object.keys(window)` revelaba `adblock`,
  `adBlockDetected`, `checkAdBlock`, `BlockAdBlock`… Ahora se definen con `enumerable: false` y
  siguen funcionando (`canRunAds === true`, `checkAdBlock() === false`).
- **Popup de scareware sin bloquear** al pulsar play: se añaden `premium-adblocker.online`
  (incluye `main_frame`) y los scripts de anuncio del reproductor `dingerepilobe.com` y
  `wokefloorer.com`.

---

## [1.2.0] — 2026-11-28

Sigilo frente a la detección de bloqueadores.

### Añadido
- **Modo sigilo** (ABN-031, activado por defecto): los anuncios se ocultan con CSS en lugar de
  borrarse del DOM, para no ser detectables por un `MutationObserver` del sitio. Solo se eliminan
  contenedores conocidos (`REMOVABLE_SELECTORS`) y recursos con `src` de adserver.
- **Defuser de detección** en el mundo MAIN (ABN-032): `canRunAds`, `adsBlocked`, `adblock`,
  `checkAdBlock`, `canShowAds` y stubs de `BlockAdBlock`/`FuckAdBlock` que nunca detectan.
- **Motor de snippets** (ABN-036): `setConstant`, `abortOnPropertyRead` y `jsonPruneFetch` en el
  mundo MAIN, con reglas por dominio en `snippets.js`.
- **Bloqueo de proveedores anti-adblock** (ABN-037): `blockthroughserve.com`, `pagefair.net`,
  `getadmiral.com`, `uponit.com`.
- **Banco de pruebas** `tests/anti-adblock/`: cebo DOM, cebo script, observador de eliminaciones,
  muro con overlay y motor de snippets, con controles negativos.
- Toggle de **modo sigilo** en el popup y `stealthMode` en el almacenamiento.

### Cambiado
- Los selectores de rastreo inline (`img[src*=…]`) pasan a ocultarse por CSS para que el modo sigilo
  no los elimine.

---

## [1.1.0] — 2026-11-28

Correcciones de fondo: la extensión pasa a hacer lo que dice.

### Añadido
- **Capa de neutralización de APIs en el mundo MAIN** (ABN-002): `injected.js` se registra en caliente
  con `chrome.scripting.registerContentScripts({ world: 'MAIN' })` solo donde debe bloquear, con
  `excludeMatches` para los sitios permitidos.
- **Lista blanca y modo por sitio reales** (ABN-006): reglas dinámicas `allowAllRequests` para la red
  y exclusión del script MAIN. El modo lista de bloqueo replica los filtros acotados por
  `initiatorDomains` (máx. 25 dominios).
- **Lista de filtros generada** (ABN-019): `rules/generated.json` desde EasyList + EasyPrivacy
  (~29 400 reglas, sin `main_frame`) y `rules/cosmetic.css` con 3 000 selectores simples. Incluye
  `tools/build_filters.py` y `rules/LISTS-NOTICE.md` (atribución CC BY-SA 3.0).
- **Panel de administración** web (ABN-024), fuera de este repositorio: moderación de reviews y bugs.
- Estadísticas reales: bloqueos de red vía `getMatchedRules` + bloqueos de DOM, con escritura
  serializada.
- Opción (desactivada por defecto) para **ocultar banners de cookies**.
- Prueba de descarga coherente: el nombre, la versión y el tamaño del ZIP se leen del artefacto real.

### Corregido
- **Comodines que bloqueaban recursos legítimos** (`*banner*`, `*popup*`, `*adserver*`…).
- **Se dejaban de bloquear CDNs compartidos** (`gstatic.com`, `clients*.google.com`,
  `connect.facebook.net`, `platform.twitter.com`).
- **Se dejó de neutralizar captchas y APIs de consentimiento**, que rompían logins.
- **Pausar ya no añade el sitio a la lista blanca** de forma permanente, y cambiar de modo no
  reactiva el ruleset pausado.
- Se eliminó el parcheo de prototipos inerte del content script y el `fetch` del CSS en runtime.
- Preferencias y listas inválidas se rechazan con un error claro en lugar de romper el popup.

### Seguridad
- El popup y el content script validan los dominios antes de usarlos en `match patterns`.
- La web deja de guardar credenciales en el repositorio (pasaron a `config.local.php`, fuera de git).

---

## [1.0.0] — 2026-07-04

Subida inicial.

### Añadido
- Bloqueo de red con `declarativeNetRequest` (91 reglas estáticas).
- Limpieza de anuncios en el DOM y hoja de estilos `inject.css`.
- Popup con toggle, tres modos, lista blanca/negra y estadísticas.
- Capa de APIs de publicidad en `injected.js` y scripts de "solo anuncios".
- Web de presentación con reviews, changelog y reporte de bugs (fuera de este repositorio).

### Limitaciones conocidas en esta versión
Esta versión se publicó antes de la auditoría técnica. Se documentan aquí porque explican los
cambios de 1.1.0:

- `injected.js` se declaraba como content script normal, por lo que corría en el mundo aislado y
  **sus parches no afectaban a la página**.
- La lista blanca, el modo por sitio y los tres modos solo afectaban a la limpieza del DOM, **no a la
  red**: los anuncios seguían bloqueados en los sitios permitidos.
- Se bloqueaban CDNs compartidos y captchas, lo que rompía fuentes, logins y reproductores.
- Los comodines de filtrado bloqueaban recursos legítimos con "banner" o "popup" en la URL.
- El botón de descarga apuntaba a un ZIP inexistente.
