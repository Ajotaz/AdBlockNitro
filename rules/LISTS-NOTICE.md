# Artefactos generados — atribución y licencia

`generated.json` y `cosmetic.css` son **generados**. No editarlos a mano: los produce
`tools/build_filters.py`.

## Origen de los datos

| Lista | Versión | Fuente |
|---|---|---|
| EasyList (anuncios) | `202611280522` | <https://easylist.to/easylist/easylist.txt> |
| EasyPrivacy (rastreadores) | `202611280522` | <https://easylist.to/easylist/easyprivacy.txt> |

Generado: 2026-11-28

## Licencia (importante)

EasyList y EasyPrivacy se distribuyen bajo **GPLv3 o CC BY-SA 3.0**. Los artefactos de este
directorio son obras derivadas (conversión ABP → DNR y ABP → CSS) y se distribuyen bajo
**CC BY-SA 3.0**, con atribución a EasyList/EasyPrivacy y a sus colaboradores.

Esa licencia aplica **a estos datos**, no al código de AdBlockNitro, que se rige por el
`LICENSE` del repositorio. Al redistribuir los artefactos hay que mantener esta atribución
y no relicenciar los datos de forma incompatible.

## Qué se convierte

- Filtros de red `block` y excepciones `allow`; `$script`/`$image`/… → `resourceTypes`;
  `$domain=` → `initiatorDomains`/`excludedInitiatorDomains`; `$third-party` → `domainType`.
- Selectores cosméticos simples (`.clase`, `#id`) que contienen un token publicitario
  delimitado (ver `AD_TOKEN` en el script).

## Qué se descarta a propósito

- `redirect`, `csp`, `removeparam`, `header`, `cookie`, `badfilter`;
- filtros con tipos negados (`~script`, …) y opciones sin equivalente;
- selectores cosméticos complejos, excepciones cosméticas (`#@#`) y scriptlets;
- filtros regex (`/…/`) — DNR los soporta, pero su semántica difiere y su presupuesto es de 1000;
- **cualquier regla con `main_frame`** (no se rompe la navegación);
- hosts de infraestructura compartida (gstatic, jsdelivr, cdnjs, Google Fonts…).

## Recuento de esta generación

| Concepto | Valor |
|---|---|
| Reglas `block` | 28000 (tope 28000) |
| Reglas `allow` (excepciones) | 1364 (tope 1500) |
| Candidatos tras deduplicar | 102697 |
| Descartados por el tope | 73320 |
| Duplicados entre listas | 13 |
| Selectores cosméticos incluidos | 3000 |
| Selectores cosméticos descartados | 15573 |
| Cosméticos de excepción ignorados | 632 |
| Regex ignoradas | 9 |
| Descartados por opciones | 49 |
| Descartados por tipo negado | 145 |
| Descartados por poco específicos | 4735 |
| Descartados por host compartido | 26 |

## Presupuesto de reglas

Chrome permite 30 000 reglas por ruleset estático. Para no acercarnos a límites globales,
el total de reglas estáticas de la extensión (rules.json + generated.json) se mantiene por
debajo de 30 000. Si subes `--limit`, revisa `docs/tools/check_rules.py`.
