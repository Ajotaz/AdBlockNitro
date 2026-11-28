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

