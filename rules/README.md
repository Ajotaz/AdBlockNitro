# `extencion/app/rules/` — artefactos de filtrado

Este directorio contiene dos tipos de archivos muy distintos. No los mezcles.

## Generados (no editar a mano)

| Archivo | Qué es | Se regenera con |
|---|---|---|
| `generated.json` | Ruleset DNR de ~29 400 reglas desde EasyList + EasyPrivacy | `python tools/build_filters.py` |
| `cosmetic.css` | 3 000 selectores simples para ocultar anuncios | ídem |
| `LISTS-NOTICE.md` | Versión exacta de cada lista, recuentos y licencia (CC BY-SA 3.0) | ídem |

Si editas `generated.json` o `cosmetic.css` a mano, el siguiente build lo sobrescribe. Los cambios
van en `tools/build_filters.py` o en las listas de origen.

## Curado a mano

`../rules.json` (78 base + 4 de ABN-037 + 3 de ABN-038 + 3 de ABN-019 = 88) es mantenimiento manual. Reglas:

- `urlFilter` **siempre** anclado a host (`||host`) o ruta de host (`||host/ruta`). Nunca comodines
  sueltos (docs/LESSONS.md L-03).
- Nunca `main_frame`: no se rompe la navegación. Excepción histórica: las 76 reglas base sí lo
  incluyen para dominios de publicidad puros; las añadidas después no.
- Nada de CDNs compartidos (gstatic, jsdelivr, cdnjs, Google Fonts) — L-04.
- Cada añadido debe pasar `python docs/tools/check_rules.py` en verde y justificarse aquí.

### Añadidos de ABN-037 (proveedores anti-adblock)

| id | Dominio | Proveedor | Fuente de la evidencia |
|---|---|---|---|
| 300 | `blockthroughserve.com` | Blockthrough | presente en el ruleset base de Adblock Plus 4.53 (ABP-STUDY §3.2) |
| 301 | `pagefair.net` | PageFair | estudio *Adblocking and Counter-Blocking* (ANTI-ADBLOCK §7) |
| 302 | `getadmiral.com` | Admiral | documentado como adblock recovery (ANTI-ADBLOCK §1.G) |
| 303 | `uponit.com` | Uponit | documentado como adblock recovery (ANTI-ADBLOCK §2) |

Solo se bloquean `script`, `xmlhttprequest`, `sub_frame` e `image`: son detectores o muros servidos
como recurso, no contenido del sitio. `btloader.com`, `pagefair.com` y `ad-shield.io` **ya venían
cubiertos** por el ruleset generado, así que no se duplicaron.

### Añadidos de ABN-038 (prueba en `cuevana3v.pro`, 2026-11-28)

| id | Dominio | Qué es | Tipos |
|---|---|---|---|
| 310 | `premium-adblocker.online` | **scareware**: popup "tu bloqueador premium" que se abre al pulsar play | incluye `main_frame` |
| 311 | `dingerepilobe.com` | red de anuncios del reproductor (script que inyecta popunders) | sin `main_frame` |
| 312 | `wokefloorer.com` | ídem | sin `main_frame` |

Los ids 311 y 312 son **dominios rotativos**: si mañana cambian, habrá que actualizarlos (por eso el
análisis de `cuevana3v.pro` está en [docs/VERIFICATION.md](../../../docs/VERIFICATION.md) con la lista
de hosts observados). El 310 sí merece `main_frame`: cerrar la pestaña de scareware es el objetivo.

## Verificación

```powershell
python docs/tools/check_rules.py        # valida ambos rulesets: 0 errores / 0 avisos
python tools/build_filters.py --no-download --coverage Ads/cuevana.html
```

### Añadidos de ABN-019 (cosecha de `cuevana3v.pro`, 2026-11-28)

| id | Dominio | Qué es | Tipos |
|---|---|---|---|
| 320 | `reichelcormier.bid` | XHR de tracking (random-word, sin contenido visual) | sin `main_frame` |
| 321 | `godsave.lgbt` | ídem | sin `main_frame` |
| 322 | `bashirian.biz` | ídem | sin `main_frame` |

Procedencia: `node tools/harvest-ad-domains.js` → `python tools/annotate_coverage.py` → revisión
manual. **`latgw.fun` se dejó fuera a propósito**: es un `script` y podría ser el SDK del reproductor;
bloquearlo sin verificar podría romper la reproducción. Queda en ABN-039.

### Cómo añadir un dominio nuevo (proceso obligatorio)

```powershell
# 1 · Descubrir qué carga la página (Chrome con --enable-unsafe-extension-debugging)
node tools/harvest-ad-domains.js --extension <ruta> --url <url> --click <selector> --out tools/.cache/harvest.json

# 2 · Ver qué cubre ya el ruleset (no duplicar)
python tools/annotate_coverage.py tools/.cache/harvest.json

# 3 · Decidir a mano: tipos de recurso + justificación en este archivo
# 4 · Validar y reconstruir
python docs/tools/check_rules.py
```
