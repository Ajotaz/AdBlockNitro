/**
 * ╔═══════════════════════════════════════════════════════════════╗
 * ║  AdBlockNitro v1.1.0 — snippets (mundo MAIN)                  ║
 * ║  Copyright (c) 2026 Ajotaz — https://ajotaz.com               ║
 * ║  Licensed under the AdBlockNitro License Agreement.           ║
 * ╚═══════════════════════════════════════════════════════════════╝
 */

// Motor de snippets (ABN-036) — versión mínima y propia, inspirada en el patrón que usa
// Adblock Plus 4.53 con `set-constant`, `abort-on-property-read` y `json-prune`
// (ver docs/ABP-STUDY.md §2.3). No se copia código ajeno: la implementación es nuestra.
//
// Para qué sirve: un detector lee una variable o un JSON y decide si bloqueas. En lugar de
// falsificar métricas del DOM (offsetHeight, getBoundingClientRect → descartado en ADR-012),
// aquí se intercepta la PROPIEDAD concreta que el detector consulta:
//
//   setConstant('canRunAds', true)                 → siempre true
//   abortOnPropertyRead('adblockConfig.detected')  → leer esa ruta lanza y rompe al detector
//   jsonPruneFetch(['adblock', 'adBlock'])         → quita claves del JSON de las respuestas fetch
//
// Las reglas viven en este archivo (no en JSON) a propósito: el mundo MAIN no puede leer
// recursos de la extensión sin exponerlos como web_accessible_resources, y hacerlo por fetch
// asíncrono llegaría tarde (el detector corre en el primer milisegundo). Ver ADR-013.

(function () {
    'use strict';

    const MAX_RULES_PER_HOST = 20;

    /**
     * Reglas por host. Formato:
     *   'ejemplo.com': [
     *     ['setConstant', 'canRunAds', true],
     *     ['abortOnPropertyRead', 'site.detector.blocked'],
     *   ]
     * Se aplica a ese host y a sus subdominios.
     *
     * Vacío a propósito: no inventamos reglas para detectores que no hemos verificado.
     * El motor está listo para cuando ABN-034 detecte un caso real.
     */
    const HOST_RULES = {
        // 'ejemplo.com': [['setConstant', 'canRunAds', true]],
    };

    /** Reglas que se aplican en todos los sitios (deben ser inocuas). */
    const GENERIC_RULES = [];

    // ── Utilidades ─────────────────────────────────────────────────────────

    function splitPath(path) {
        if (typeof path !== 'string' || path === '') return null;
        const parts = path.split('.');
        for (const part of parts) {
            if (!part || part.length > 64) return null;
        }
        return parts;
    }

    /** Devuelve { parent, key } del penúltimo tramo, o null si no se puede resolver. */
    function resolveParent(parts) {
        let parent = window;
        for (let i = 0; i < parts.length - 1; i++) {
            const key = parts[i];
            const next = parent[key];
            if (next === undefined || next === null) {
                // Creamos el objeto intermedio para que la ruta exista (es lo que espera el detector).
                try {
                    parent[key] = {};
                } catch (e) {
                    return null;
                }
            } else if (typeof next !== 'object' && typeof next !== 'function') {
                return null;
            }
            parent = parent[key];
        }
        return { parent: parent, key: parts[parts.length - 1] };
    }

    function maskNative(fn) {
        try {
            Object.defineProperty(fn, 'toString', {
                value: function () { return 'function () { [native code] }'; },
                configurable: true,
                writable: true,
            });
        } catch (e) { /* noop */ }
        return fn;
    }

    // ── Primitivas ─────────────────────────────────────────────────────────

    /**
     * Fija una propiedad a un valor constante. Las escrituras del sitio se aceptan pero no
     * cambian lo que se lee, así que el detector siempre ve el valor "bueno".
     */
    function setConstant(path, value) {
        const parts = splitPath(path);
        if (!parts) return false;

        const target = resolveParent(parts);
        if (!target) return false;

        try {
            Object.defineProperty(target.parent, target.key, {
                configurable: true,
                enumerable: true,
                get: function () { return value; },
                set: function () { /* se ignora a propósito */ },
            });
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Hace que leer la propiedad lance. Se usa cuando el detector aborta al capturar la
     * excepción: el flujo se rompe antes de mostrar el muro.
     */
    function abortOnPropertyRead(path) {
        const parts = splitPath(path);
        if (!parts) return false;

        const target = resolveParent(parts);
        if (!target) return false;

        try {
            Object.defineProperty(target.parent, target.key, {
                configurable: true,
                enumerable: false,
                get: function () {
                    throw new ReferenceError(parts[parts.length - 1] + ' is not defined');
                },
                set: function () { /* noop */ },
            });
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Quita claves de las respuestas JSON de `fetch`. Solo se activa si hay reglas:
     * parchear fetch siempre es detectable y no queremos hacerlo "por si acaso".
     */
    function jsonPruneFetch(paths) {
        if (!Array.isArray(paths) || paths.length === 0) return false;
        if (typeof window.fetch !== 'function') return false;
        if (window.fetch.__abnPruned) return true;

        const original = window.fetch;
        const prune = function (value, depth) {
            if (!value || typeof value !== 'object' || depth > 4) return value;
            if (Array.isArray(value)) {
                for (const item of value) prune(item, depth + 1);
                return value;
            }
            for (const key of paths) {
                if (Object.prototype.hasOwnProperty.call(value, key)) {
                    try { delete value[key]; } catch (e) { /* noop */ }
                }
            }
            for (const key of Object.keys(value)) prune(value[key], depth + 1);
            return value;
        };

        const patched = maskNative(function fetch() {
            const promise = original.apply(window, arguments);
            return promise.then(function (response) {
                try {
                    const json = response.json;
                    if (typeof json !== 'function') return response;
                    Object.defineProperty(response, 'json', {
                        configurable: true,
                        value: function () {
                            return json.apply(response, arguments).then(function (data) {
                                return prune(data, 0);
                            });
                        },
                    });
                } catch (e) { /* respuesta no mutable */ }
                return response;
            });
        });
        patched.__abnPruned = true;

        try {
            window.fetch = patched;
            return true;
        } catch (e) {
            return false;
        }
    }

    const APPLIERS = {
        setConstant: function (args) { return setConstant(args[0], args[1]); },
        abortOnPropertyRead: function (args) { return abortOnPropertyRead(args[0]); },
        jsonPruneFetch: function (args) { return jsonPruneFetch(args[0]); },
    };

    // ── Aplicación de reglas ───────────────────────────────────────────────

    function applyRules(rules, source) {
        if (!Array.isArray(rules)) return 0;
        let applied = 0;
        for (const rule of rules.slice(0, MAX_RULES_PER_HOST)) {
            if (!Array.isArray(rule) || rule.length === 0) continue;
            const [name, ...args] = rule;
            const applier = APPLIERS[name];
            if (!applier) continue;
            try {
                if (applier(args)) applied++;
            } catch (e) { /* una regla rota no debe romper la página */ }
        }
        if (applied > 0) {
            console.debug('[AdBlockNitro] snippets aplicados (' + source + '):', applied);
        }
        return applied;
    }

    function hostMatches(hostname, domain) {
        return hostname === domain || hostname.endsWith('.' + domain);
    }

    function run() {
        const hostname = (window.location.hostname || '').toLowerCase();
        applyRules(GENERIC_RULES, 'genéricas');

        for (const [domain, rules] of Object.entries(HOST_RULES)) {
            if (hostMatches(hostname, domain)) {
                applyRules(rules, domain);
            }
        }
    }

    try {
        run();
    } catch (e) {
        console.debug('[AdBlockNitro] snippets: fallo al aplicar', e && e.message);
    }

    // API expuesta SOLO en la página del banco de pruebas (tests/anti-adblock/snippets-engine.html).
    // ABN-057: en una web real este global era detectable con `'__abnSnippets' in window` o
    // `Object.getOwnPropertyNames(window)`, aunque no fuera enumerable. La condición es la ruta exacta
    // del banco: con `localhost` a secas, cualquier página local (incluido el propio cebo de atributos)
    // lo vería.
    const EN_BANCO = /snippets-engine\.html$/.test(location.pathname) &&
        /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (EN_BANCO) {
        try {
            Object.defineProperty(window, '__abnSnippets', {
                value: Object.freeze({ setConstant, abortOnPropertyRead, jsonPruneFetch, countRules: function () {
                    return Object.keys(HOST_RULES).length + GENERIC_RULES.length;
                } }),
                configurable: true,
                enumerable: false,
                writable: false,
            });
        } catch (e) { /* noop */ }
    }
})();
