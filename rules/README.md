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

`../rules.json` (78 reglas base + 4 añadidas en ABN-037 = 82) es mantenimiento manual. Reglas:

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

## Verificación

```powershell
python docs/tools/check_rules.py        # valida ambos rulesets: 0 errores / 0 avisos
python tools/build_filters.py --no-download --coverage Ads/cuevana.html
```
