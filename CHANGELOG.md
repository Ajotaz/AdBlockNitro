# Changelog — AdBlockNitro

Todas las versiones notables de la extensión. Formato basado en
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versionado
[SemVer](https://semver.org/lang/es/).

Cada versión corresponde a un tag `vX.Y.Z` en este repositorio. El paquete instalable se
genera desde el árbol del tag (`manifest.json` en la raíz).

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

