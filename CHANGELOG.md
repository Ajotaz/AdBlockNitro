# Changelog — Nitrosen

Todas las versiones notables de la extensión. Formato basado en
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versionado
[SemVer](https://semver.org/lang/es/).

Cada versión corresponde a un tag `vX.Y.Z` en este repositorio. El paquete instalable se
genera desde el árbol del tag (`manifest.json` en la raíz).

> Las entradas anteriores a la 1.3.0 hablan de **AdBlockNitro** porque así se llamaba el producto
> entonces. No se reescribe el historial (ABN-081).

---

## [1.3.0] — 2026-11-29

### Cambiado
- **El producto pasa a llamarse Nitrosen.** Es el nombre del dominio desde hace varias versiones; ahora
  también el de la extensión, el popup, la web y el ZIP. Sin cambios de fondo: mismos permisos, mismas
  listas y cero peticiones de red.
- **El repositorio pasa de `Ajotaz/AdBlockNitro` a `Ajotaz/nitrosen`.**
- **El paquete se llama `Nitrosen-vX.Y.Z.zip`.** Las descargas de las versiones anteriores siguen
  apuntando a su asset original, que no se ha renombrado.

  ⚠️ **Si tenías la extensión cargada descomprimida, perderás los ajustes.** Chrome deriva el ID de una
  extensión desempaquetada de la ruta de su carpeta, y `chrome.storage.local` va por ID: al cambiar la
  carpeta, el ID es otro y las listas, el modo y las estadísticas empiezan de cero. Todavía no hay
  exportar/importar ajustes (sería otro ítem). Instalada desde la Chrome Web Store no te afecta.

### Corregido
- **El interruptor de diagnóstico no guardaba el estado.** Se marcaba en el popup pero no se escribía en el
  almacenamiento, así que al reabrir el popup (o reiniciar el navegador) volvía a «desactivado» y no había
  registro. Ahora persiste y se relee el estado real (ABN-075).
- **Los anuncios ya no abren una pestaña al buscar en el vídeo.** Con un vídeo reproduciéndose,
  `window.open` hacia otro sitio se corta antes de crear la pestaña (la que se llevaba el foco y dejaba la
  reproducción en pausa). Cubre también el clic de **play** (el anuncio salta antes de que el vídeo empiece).
- **La recuperación del reproductor podía recargar el vídeo en bucle.** El cupo de intentos era por
  instancia del reproductor: en webs que recrean el player (o al cambiar de episodio) el contador volvía a
  cero y se recargaba el medio cada ~15 s. Ahora el cupo es de la página (3 por 5 minutos, ABN-076).

### Añadido
- **Registro de diagnóstico** (apagado por defecto). En Configuración → Diagnóstico: escribe en la consola
  lo que hace la extensión (recuperación del reproductor, recorte, precarga y silencio de las conexiones)
  y el botón «Copiar registro de esta pestaña» lo deja listo para pegar. Con el interruptor apagado no se
  escribe nada ni queda atributo en el DOM.

---

## [1.2.14] — 2026-11-29

### Añadido
- **Aviso de sitio que dejó de responder.** Si un WebSocket lleva callado más de lo normal (2,5 × su
  cadencia, mínimo 3 s), el popup lo dice: «Este sitio lleva N s sin recibir datos… recarga». No
  reconecta ni toca el socket: se midió que el servidor rechaza el re-join (ADR-018).

---

## [1.2.13] — 2026-11-29

La capa MAIN vuelve a estar en el paquete que se descarga, y las estadísticas dejan de mentir.

### Corregido
- **El ZIP publicado no llevaba `player.js`**: el registro de la capa MAIN fallaba **entero** y con él
  desaparecían el defuser de detección, el motor de snippets y las funciones de vídeo desde la v1.2.7.
  Ahora el paquete se construye copiando todo el árbol y se valida antes de publicar (ABN-054).
- **Estadísticas:** el reset ya no deja que los contadores reaparezcan, el cursor de red no pierde
  bloqueos ni los cuenta dos veces, y cada dominio se atribuye al ruleset del que sale su regla
  (ABN-058, ABN-059).
- **El contador de red se congelaba:** el popup agotaba la cuota de `getMatchedRules` en unos 30 s.
  Ahora hay un freno por pestaña y un aviso único si la cuota se agota (ABN-071).
- **«Funciones de vídeo» borraba el recorte activado**, y el popup mostraba apagado lo que estaba
  encendido si había algún sitio en la lista de funciones de vídeo desactivadas (ABN-056).
- **Menos rastro para el anti-adblock:** los atributos de vídeo solo se escriben cuando el valor no es
  el de defecto y con nombres neutros, y la API de snippets ya no existe fuera del banco de pruebas
  (ABN-057).

### Notas
- Hay que **recargar las pestañas abiertas**: el registro de la capa MAIN se aplica en la siguiente
  navegación.
- La web publicada en esta misma versión corrige el formulario de reportes, que rechazaba todos los
  envíos como «demasiado rápido» (ABN-072), y añade límite de frecuencia, cabeceras de seguridad y
  logout por POST (ABN-061, ABN-068).

---

## [1.2.12] — 2026-11-28

Funciones de vídeo en cualquier reproductor, con guarda para los protegidos.

### Añadido
- **Guarda de DRM**: si el `<video>` tiene `mediaKeys` (Widevine/PlayReady/FairPlay), la extensión **no
  recarga el medio**. Recargarlo destruiría el `MediaSource` y la sesión de licencias: se cambiaría un
  fallo por otro. Ante cualquier duda, se asume protegido.
- **Pausa y reanudación genéricas** para todos los `<video>`, protegidos incluidos: pausar no rompe
  licencias y conserva el colchón de vídeo.

### Medido
- **YouTube**, sin código específico: el watchdog y el gancho de `MediaSource` ya se enganchaban solos.
  Corte de red de 4 s ⇒ `paused` en 16,4 s con 31,7 s de colchón; al volver, `playing` en 21,4 s.
- **Guarda de DRM** con caso simulado (`tests/player/drm-guard.html`): **0 llamadas a `load()`** en el
  vídeo con `mediaKeys` y 1 en el libre.

### Fuera de alcance, a propósito
Netflix, Amazon Prime Video y Yandex de pago: dependen de DRM y sus términos prohíben manipular el
reproductor. No se añade soporte ni se anuncia.

---

## [1.2.11] — 2026-11-28

Funciones de vídeo desactivables por sitio.

### Añadido
- **Interruptor «Funciones de vídeo»** en la tarjeta *Sitio actual* del popup: apaga **recuperación del
  reproductor, liberación de buffer y precarga** en ese dominio, sin desinstalar y sin tocar el bloqueo.
- Se aplica **en vivo** (mensaje al content script), sin recargar; persiste en `playerOffSites` (tope 200).

### Por qué
Las tres funciones parchean objetos de la página (`jwplayer`, `MediaSource`, `fetch`,
`XMLHttpRequest`). Si un sitio se lleva mal con ello, la alternativa era apagarlas en todas partes.

Inspirado en la activación por hostname de **StreamBoost** (`docs/PRIOR-ART.md`); implementación propia.

---

## [1.2.10] — 2026-11-28

La precarga deja de poder descargar dos veces el mismo segmento.

### Añadido
- **Registro de las peticiones del reproductor** (URL y «en vuelo») reutilizando los ganchos de red que
  ya capturaban la playlist.
- La precarga arranca desde **el borde del buffer** en vez del punto de reproducción: no vuelve a bajar
  lo que el reproductor ya tiene.
- Se salta un segmento si el reproductor ya lo pidió, si lo está descargando o si ya lo precargamos.

### Medido
| | Valor |
|---|---|
| Segmentos precargados | 9 |
| Peticiones del reproductor | 25 |
| URLs en ambos | 6 |
| Servidas desde caché | **6** |
| Por red | **0** · **0 bytes duplicados** |

Inspirado en la fusión de peticiones en vuelo de **StreamBoost** (ver `docs/PRIOR-ART.md`); la
implementación es propia.

### Límite conocido
La carrera «ambos piden el mismo segmento a la vez» no se ha podido provocar en la prueba: las guardas
existen, la evidencia empírica es del caso secuencial.

---

## [1.2.9] — 2026-11-28

Dos funciones opcionales de memoria para el reproductor. Las dos apagadas por defecto.

### Añadido
- **Liberar buffer ya visto** (ABN-049): recorta con `SourceBuffer.remove(0, currentTime - margen)` el
  vídeo ya reproducido, conservando los últimos 60 s. Gancho en `MediaSource.prototype.addSourceBuffer`
  instalado en `document_start`. Medido: el back buffer se queda en 43-58 s mientras la reproducción
  avanza, sin interrupciones. **No amplía el buffer por delante** (JW tiene tope de política, no de
  memoria): sirve para RAM, que en sesiones largas puede llegar a cientos de MB.
- **Precargar vídeo** (ABN-048): guarda 5/10/20 min por delante en la **caché HTTP**, aprovechando que
  los segmentos traen `max-age=31536000` y la playlist `#EXT-X-ALLOW-CACHE:YES`. Medido: 21 → 43
  peticiones, y con la **red cortada** un segmento precargado se sirve con `status 200` y 1,75 MB desde
  la caché.
- Selector de minutos en el popup para la precarga.

### Frenos de la precarga
- Solo sin `saveData` y sin `2g`/`slow-2g`.
- Solo con **≥ 45 s de colchón** por delante y sin que el reproductor esté bufferizando.
- Tope de 220 MB por sesión; se cancela al navegar o al perder la red.

### Corregido
- El interruptor de «recuperación del reproductor» gobernaba también la precarga y el recorte: ahora
  cada función tiene el suyo y son independientes.
- El freno original exigía `downlink ≥ 3` Mbps; la máquina reporta **1,5 Mbps** mientras reproduce un
  vídeo de 1,34 Mbps sin cortes, así que la precarga **nunca se ejecutaba**. Ahora se usa el colchón.

---

## [1.2.8] — 2026-11-28

Corregido el panel de la 1.2.7.

### Corregido
- Las tarjetas de **modo estricto** y **recuperación del reproductor** quedaban **dentro de un
  `.toggle-row`**: se pintaban en dos columnas, desbordaban el ancho del panel y la primera se comía
  el cierre de la tarjeta anterior. Ahora cada una es su propia `.card` dentro de `.popup-container`.
- Se eliminaron la etiqueta `<div class="toggle-row">` y el `</p></div>` huérfanos que quedaron al
  insertar los bloques.

Comprobado en Chrome: las tres tarjetas (sigilo, estricto, reproductor) miden 340 px, empiezan en
x=20 y su padre es `.popup-container`; el panel está equilibrado (40 `<div>` / 40 `</div>`).

---

## [1.2.7] — 2026-11-28

Recuperación del reproductor: un corte de red ya no deja el vídeo muerto para siempre.

### Añadido
- **`player.js`** (mundo MAIN): vigila los reproductores de JW Player y los `<video>` normales.
  - **Prevención:** al perder la red pausa; al volver, reanuda en el mismo punto. No llega al `error`.
  - **Recuperación:** si hay `error` o lleva más de 15 s en `buffering` sin avanzar, recarga el item
    (`load(getPlaylistItem())`), espera a que el medio esté listo y vuelve a la posición guardada.
  - Límite de 3 intentos por reproductor cada 5 minutos; no actúa sin red ni con `saveData`.
- **Interruptor «Recuperación del reproductor»** en el popup, **activado por defecto** (solo actúa
  cuando el reproductor ya está roto o sin red). La posición se guarda también en `sessionStorage`
  para sobrevivir a una recarga.

### Medido (JW Player 8 en cuevana, `Network.emulateNetworkConditions`)
| Escenario | Antes | Ahora |
|---|---|---|
| 20 s sin red con el buffer agotado | `error` en 1200 s, **no vuelve nunca** | `playing` en **1204 s** a los ~8 s de volver la red |
| 5 s sin red (dentro del buffer) | `playing` o `error` según el caso | `paused` y reanuda en el mismo punto |
| Interruptor apagado | `error` persistente | `error` persistente (control negativo) |

### Corregido durante el desarrollo
- El `error` ocurría estando offline y la guarda `!navigator.onLine` lo descartaba para siempre: ahora
  queda **pendiente** y se reintenta al volver la red.
- Reanudaba en el minuto 0 porque la posición salía del último evento `time`: ahora se pregunta a
  `getPosition()`.

### Nota honesta
No elimina los parones: ese reproductor sirve **una sola calidad de 720p a 1,34 Mbps**, así que por
debajo de ese ancho de banda el parón es inevitable. Reduce el tiempo muerto y no pierde el punto.

---

## [1.2.6] — 2026-11-28

Modo estricto opcional: gestores de consentimiento y fuentes de terceros.

### Añadido
- **Modo estricto** en el popup, **apagado por defecto**. Añade dos reglas dinámicas:
  - bloqueo de **20 gestores de consentimiento** (privacy-center, Sourcepoint, OneTrust, Cookiebot,
    Usercentrics, Didomi, Quantcast…);
  - bloqueo de **fuentes servidas por terceros** (`resourceTypes: ['font']` + `domainType: thirdParty`).
- El texto del interruptor explica el coste: sin aviso de cookies y con tipografía distinta.

### Medido (elmundo.es)
| Modo | Datos | Bloqueos | Fuentes | Banner |
|---|---|---|---|---|
| por defecto | 3,32 MB | 13 | 12 | presente |
| estricto | **2,61 MB** | **38** | 0 | ausente |

Ahorro extra del **21 %**; frente a navegar sin extensión, 4,60x más rápida.

### Corregido
- El interruptor se guardaba pero no instalaba reglas: `STORAGE_KEYS` no incluía `strictMode`, así que
  el estado leía `false` siempre. Lo detectó la medición (el modo estricto ahorraba 0,02 MB).

---

## [1.2.5] — 2026-11-28

Cobertura: el techo de 30 000 reglas era nuestro, no de Chrome.

### Cambiado
- **Presupuesto de reglas de 28 000 a 60 000.** `getAvailableStaticRuleCount()` devuelve 300 554 en
  Chrome 158, así que el tope de 30 000 (que se creía de Chrome) nos estaba costando el **72 % de la
  cobertura de las listas**. Ahora se usan 60 000 bloqueos + 1 364 excepciones, y el recorte baja de
  73 333 a 41 320 reglas descartadas.
- **El recorte ordena por consenso, no por longitud.** Antes se quedaban fuera los dominios con nombre
  largo y muy citados: `imasdk.googleapis.com` estaba en el puesto 65 206 de 94 582 y
  `googlesyndication.com` en el 67 566 (solo se bloqueaban por estar en la lista curada). Con el
  ranking nuevo pasan al 18 y al 92.
- **`generated.json` se escribe compacto** (8,3 MB con 60 000 reglas, frente a los 12 MB que ocuparía
  con sangría) y se genera **`rules/host-map.json`** (1,5 MB) para que el service worker traduzca los
  bloqueos a dominios sin parsear el ruleset completo.

### Añadido (reglas curadas)
- `adtcdn.unidadeditorial.es` y `adtcdn2.unidadeditorial.es`: CDN publicitaria del grupo Unidad
  Editorial. Medido: 0,66 MB en la portada de elmundo.es.
- `sdk.mrf.io`: SDK de monetización de Marfeel.
- `imasdk.googleapis.com`: bloqueo base del SDK de anuncios de vídeo de Google. EasyList lo bloquea por
  dominio completo y añade excepciones por ruta para los reproductores que lo necesitan; nuestro
  conversor conservaba las excepciones y perdía el bloqueo.

### Medido (3 cargas por modo, caché limpia)
| Web | Datos antes | Datos ahora | Ahorro | Velocidad |
|---|---|---|---|---|
| 20minutos.es | 7,46 MB | **7,33 MB** | 0,67 MB | 1,66x |
| marca.com | 3,71 MB | **2,72 MB** | 2,47 MB | 2,26x |
| elmundo.es | 4,26 MB | **3,32 MB** | 4,76 MB | 4,29x |

Mediana de ahorro: **2,47 MB por página** (antes 1,39). Mínimo de velocidad: **1,66x** (antes 1,52).
Las tres webs se comprueban después: 203, 316 y 192 artículos en portada, sin errores.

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
