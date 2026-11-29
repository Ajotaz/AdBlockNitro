/**
 * ╔═══════════════════════════════════════════════════════════════╗
 * ║  Nitrosen v1.3.0                                               ║
 * ║  Copyright (c) 2026 Ajotaz — https://ajotaz.com               ║
 * ║  Contact: contact@ajotaz.com                                  ║
 * ║  GitHub: https://github.com/Ajotaz/nitrosen                   ║
 * ║  Licensed under the Nitrosen License Agreement.               ║
 * ║  See LICENSE for full terms.                                  ║
 * ╚═══════════════════════════════════════════════════════════════╝
 */

// Nitrosen — Capa 2: limpieza del DOM.
//
// Qué hace:
//   · Elimina contenedores de anuncios por selector y por dominio de origen.
//   · Observa inserciones nuevas y las procesa sin re-escanear toda la página.
//   · Aplica (solo si el usuario lo pide) el CSS que oculta banners de cookies.
//   · Reporta a background los bloqueos para las estadísticas.
//
// Qué NO hace (a propósito):
//   · No parchea Element.prototype ni window: en un content script eso vive en un mundo
//     aislado y no afecta a la página (docs/LESSONS.md L-01). Usa injected.js (MAIN).
//   · No inyecta CSS por fetch: inject.css se declara en el manifest (L-14).
//   · No modifica whitelist/blacklist como efecto colateral (L-06).

(function () {
    'use strict';

    const CONFIG = {
        debug: false,
        baseInterval: 700,
        maxInterval: 15000,
        maxEmptyPasses: 12,
        statsFlushDelay: 1200,
    };

    const CONSENT_ATTR = 'data-abn-consent';

    // ABN-057: canal content (mundo aislado) → scripts MAIN. El mundo MAIN no puede leer
    // `chrome.storage`, así que el estado viaja en atributos de <html>. Dos reglas para no delatarse:
    //   1) solo se escribe el atributo cuando el valor **difiere del de defecto**;
    //   2) los nombres no llevan las iniciales del proyecto.
    // Con los ajustes de fábrica (recuperación on, recorte off, precarga off) no queda ningún atributo.
    const ATTR_MEDIA = 'data-media-state';
    const ATTR_TRIM = 'data-media-trim';
    const ATTR_PREFETCH = 'data-media-prefetch';

    // Dominios de publicidad/analítica. NO incluir CDNs compartidos (gstatic, cdnjs,
    // cloudflare…): rompen webs normales (docs/LESSONS.md L-04).
    const AD_DOMAINS = [
        'googleadservices.com', 'googlesyndication.com', 'doubleclick.net',
        'googletagmanager.com', 'googletagservices.com', 'amazon-adsystem.com',
        'adnxs.com', 'criteo.com', 'criteo.net', 'pubmatic.com', 'openx.net',
        'rubiconproject.com', 'casalemedia.com', 'adsrvr.org', 'advertising.com',
        'adsymptotic.com', 'adsafeprotected.com', 'moatads.com',
        'scorecardresearch.com', 'quantserve.com', 'media.net', 'yieldmo.com',
        'analytics.twitter.com', 'bat.bing.com',
        'ads.yahoo.com', 'advertising.yahoo.com', 'adsystem.yahoo.com',
        'outbrain.com', 'taboola.com', 'revcontent.com', 'mgid.com',
        'adform.net', 'adroll.com', 'sharethrough.com', 'teads.tv',
        'spotxchange.com', 'smartadserver.com', 'iasds.net', 'doubleverify.com',
        'fundingchoicesmessages.google.com', 'tag.aticdn.net',
        'cdn.prebid.org', 'prebid-server.rubiconproject.com', 'prebid.media.net',
        'eus.rubiconproject.com', 'fastlane.rubiconproject.com',
        'hb.pubmatic.com', 'showads.pubmatic.com', 'ib.adnxs.com',
        'bidder.criteo.com', 'static.criteo.net', 'hb.yieldmo.com',
        'cdn.yieldmo.com', 'hb.yahoo.net', 'google-analytics.com',
    ];

    const RELAXED_DOMAINS = [
        'googleadservices.com', 'googlesyndication.com', 'doubleclick.net',
        'googletagmanager.com', 'googletagservices.com', 'amazon-adsystem.com',
        'adnxs.com', 'criteo.com', 'criteo.net', 'pubmatic.com', 'openx.net',
        'rubiconproject.com',
    ];

    const AD_SELECTORS = [
        '.adsbygoogle', '.adsbygoogle-noablate', 'ins.adsbygoogle',
        '[data-ad-client]', '[data-ad-slot]', '[data-google-query-id]',
        'iframe[name="googlefcPresent"]', 'iframe#google_esf',
        'iframe[src*="googlesyndication.com"]', 'iframe[src*="doubleclick.net"]',
        'iframe[src*="googleadservices.com"]', 'iframe[src*="google.com/pagead"]',
        'iframe[src*="googletagservices.com"]', 'iframe[src*="amazon-adsystem.com"]',
        'iframe[src*="adnxs.com"]', 'iframe[src*="criteo.com"]',
        'iframe[src*="pubmatic.com"]', 'iframe[src*="openx.net"]',
        'iframe[src*="rubiconproject.com"]', 'iframe[title="Advertisement"]',
        'iframe[src*="outbrain.com"]', 'iframe[src*="taboola.com"]',
        'script[src*="googlesyndication.com"]', 'script[src*="doubleclick.net"]',
        'script[src*="googleadservices.com"]', 'script[src*="amazon-adsystem.com"]',
        '#google_ads_frame', '#google_ads_frame1', '#google_ads_frame2',
        '#aswift_0', '#aswift_1', '#aswift_2', '#ad_iframe', '#mys-wrapper',
        '[id*="google_ads"]:not([data-ved]):not(.g):not(.rg_i)',
        '.ad-wrapper', '.ad-container', '.ad-unit', '.ad-slot',
        '.ad-banner', '.ad-box', '.sponsored-content',
        '.native-ad', '.outbrain', '.taboola', '.revcontent', '.mgid',
        '#google_center_div', '#ad_unit', '.ad_container', '.google-ad',
        '.google-ad-container',
    ];

    // Solo en modo estricto: rastreadores inline (no son anuncios visibles).
    const TRACKER_SELECTORS = [
        '[id*="__gtm"]', 'img[src*="google-analytics.com"]',
        'img[src*="facebook.com/tr"]', 'img[src*="scorecardresearch.com"]',
        'img[src*="quantserve.com"]', 'img[src*="doubleclick.net"]',
    ];

    // Solo estos contenedores se eliminan del DOM. Son nodos de anuncio conocidos, no cebos:
    // eliminarlos libera memoria y evita que vuelvan a cargar. Todo lo demás se oculta con CSS
    // (inject.css + rules/cosmetic.css), porque eliminar nodos genéricos delata al bloqueador
    // ante un MutationObserver del sitio (docs/ANTI-ADBLOCK.md §1.D y ABN-031).
    const REMOVABLE_SELECTORS = [
        '.adsbygoogle',
        '.adsbygoogle-noablate',
        'ins.adsbygoogle',
        '#google_ads_frame',
        '#google_ads_frame1',
        '#google_ads_frame2',
        '#aswift_0',
        '#aswift_1',
        '#aswift_2',
        '#ad_iframe',
        '#mys-wrapper',
        '#google_center_div',
        'iframe[name="googlefcPresent"]',
        'iframe#google_esf',
    ].join(',');

    // ── Muros anti-adblock (ABN-033) ─────────────────────────────────────
    // Heurística CONSERVADORA: se exige que se cumplan TODAS las condiciones antes de tocar nada.
    const WALL_TEXT = /adblock|ad[\s-]?block|bloqueador(?:es)?\s+de\s+anuncios|bloquea(?:dor)?\s+de\s+anuncios|desactiva(?:r)?\s+(?:tu|el|su)\s+(?:bloqueador|adblock)|disable\s+(?:your\s+)?ad[\s-]?block|turn\s+off\s+(?:your\s+)?ad[\s-]?block/i;
    const WALL_MIN_Z_INDEX = 1000;
    const WALL_MIN_AREA_RATIO = 0.6;
    const WALL_SCAN_DELAYS = [800, 1600, 2600, 4000, 6000, 9000, 14000];
    let wallsNeutralized = 0;

    // Contenido legítimo que nunca debe eliminarse (SERP de Google, miniaturas de vídeo).
    const PROTECTED_SELECTORS = [
        '[data-ved]', '.rg_i', '.YQ4gaf', '.bRMDJf', '.yuRUbf', '.LC20lb',
        '.VwiC3b', '.ytd-thumbnail', '#thumbnail', '[data-abn-keep]',
    ].join(',');

    const state = {
        enabled: true,
        mode: 'strict',
        siteMode: 'default',
        isWhitelisted: false,
        isBlacklisted: false,
        blocklistMode: false,
        blockConsent: false,
        stealth: true,
        playerRecovery: true,
        trimBackBuffer: false,
        trimSeconds: 60,
        prefetchMinutes: 0,
        playerOffForSite: false,
        debugLog: false,
        active: false,
        ready: false,
    };

    let seenNodes = new WeakSet();
    let selectorCache = { key: '', value: '' };
    let observer = null;
    let timer = null;
    let interval = CONFIG.baseInterval;
    let emptyPasses = 0;
    let frameScheduled = false;

    let pendingAds = 0;
    let pendingDomains = new Set();
    let statsTimer = null;

    function log(...args) {
        if (CONFIG.debug) console.debug('[Nitrosen]', ...args);
    }

    // ABN-075: registro de diagnóstico que el popup puede copiar. Se guarda en memoria y, si está
    // encendido, se publica en <html> para que la capa MAIN escriba sus propias trazas.
    const logRing = [];
    const LOG_ATTR = 'data-media-log';

    function registrar(mensaje, datos) {
        if (!state.debugLog) return;
        const entrada = { at: Date.now(), f: 'content', m: mensaje };
        if (datos !== undefined) entrada.d = datos;
        logRing.push(entrada);
        if (logRing.length > 150) logRing.shift();
    }

    /** Une las trazas de la capa MAIN (`player.js` y `netwatch.js`) con las de este script. */
    function leerLogCompleto() {
        const lineas = logRing.slice();
        for (const fuente of ['player', 'net']) {
            try {
                const sink = document.querySelector('script[data-abn-log="' + fuente + '"]');
                if (!sink || !sink.textContent) continue;
                const suyas = JSON.parse(sink.textContent);
                if (Array.isArray(suyas)) {
                    for (const linea of suyas) lineas.push(Object.assign({ f: fuente }, linea));
                }
            } catch (e) { /* el sink se está reescribiendo */ }
        }
        lineas.sort((a, b) => (a.at || 0) - (b.at || 0));
        return lineas.slice(-150);
    }

    function aplicarLog() {
        try {
            const doc = document.documentElement;
            if (state.debugLog) doc.setAttribute(LOG_ATTR, '1');
            else doc.removeAttribute(LOG_ATTR);
        } catch (e) { /* sin DOM todavía */ }
    }

    // ── Selectores ──────────────────────────────────────────────────────────

    function activeSelectors() {
        const key = state.mode;
        if (selectorCache.key === key) return selectorCache.value;

        const list = state.mode === 'relaxed'
            ? AD_SELECTORS.filter((selector) => !/iframe\[src\*="(criteo|pubmatic|openx|rubiconproject|outbrain|taboola)/.test(selector))
            : AD_SELECTORS.concat(TRACKER_SELECTORS);

        selectorCache = { key, value: list.join(',') };
        return selectorCache.value;
    }

    function isAdDomain(src) {
        if (!src) return false;
        try {
            const url = new URL(src, window.location.href);
            const hostname = url.hostname.toLowerCase();
            if (!hostname || hostname === window.location.hostname.toLowerCase()) return false;

            const list = state.mode === 'relaxed' ? RELAXED_DOMAINS : AD_DOMAINS;
            return list.some((domain) => hostname === domain || hostname.endsWith('.' + domain));
        } catch (e) {
            return false;
        }
    }

    function isProtected(el) {
        if (!el || !el.tagName) return true;
        if (el.tagName === 'IMG') {
            return !isAdDomain(el.src || el.getAttribute('src') || '');
        }
        try {
            return !!el.closest(PROTECTED_SELECTORS);
        } catch (e) {
            return false;
        }
    }

    // ── Limpieza ────────────────────────────────────────────────────────────

    function removeNode(el) {
        const parent = el.parentNode;
        if (!parent) return false;
        try {
            parent.removeChild(el);
            return true;
        } catch (e) {
            return false;
        }
    }

    function trackDomain(src) {
        if (!src) return;
        try {
            pendingDomains.add(new URL(src, window.location.href).hostname.toLowerCase());
        } catch (e) { /* noop */ }
    }

    // ── Micro-cebos (ABN-041) ─────────────────────────────────────────────
    // Un cebo anti-adblock típico es un div diminuto (5x5 px), vacío, posicionado en absoluto y
    // con clase de anuncio (`ad-banner`, `ad-box`…), que el sitio mide para saber si lo ocultamos.
    // Caso real: shrinkme.click crea `#ad-banner.ad-banner.ad-box` con height/width 5px y luego
    // hace `$("#ad-banner").filter(":visible")`. Como nuestro CSS ocultaba `.ad-banner`, el cebo
    // medía 0x0 y el sitio nos bloqueaba.
    const MICRO_BAIT_MAX_PX = 12;
    const AD_ISH_NAME = /(^|[-_])(ad|ads|adv|advert|adsense|adslot)([-_]|$)|ad-?banner|ad-?box|ad-?slot|ad-?container|adsbygoogle|banner-?ad/i;

    /** ¿Es un cebo de detección diminuto? Se exige ser muy conservador: vacío, sin hijos y mínimo. */
    function isMicroBait(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;

        const name = (el.id || '') + ' ' + String(el.className || '');
        if (!AD_ISH_NAME.test(name)) return false;
        if (el.children && el.children.length > 0) return false;
        if ((el.textContent || '').trim().length > 0) return false;

        const inline = el.style || {};
        const height = parseInt(inline.height, 10);
        const width = parseInt(inline.width, 10);
        const tiny = (Number.isFinite(height) && height <= MICRO_BAIT_MAX_PX)
            || (Number.isFinite(width) && width <= MICRO_BAIT_MAX_PX);
        if (!tiny) return false;

        const position = inline.position || getComputedStyle(el).position;
        return position === 'absolute' || position === 'fixed';
    }

    /**
     * Devuelve el cebo a la vida: se marca y se fuerza visible con estilo inline `!important`, que
     * gana a la hoja de estilos `!important`. El cebo mide lo que el sitio espera, así que deja de
     * considerarnos bloqueadores, y en pantalla sigue siendo un cuadrado de 5 px.
     */
    function rescueBait(el) {
        if (el.getAttribute('data-abn-bait') === '1') return false;
        el.setAttribute('data-abn-bait', '1');
        el.style.setProperty('display', 'block', 'important');
        el.style.setProperty('visibility', 'visible', 'important');
        el.style.setProperty('opacity', '1', 'important');
        log('micro-cebo rescatado:', el.id || el.className);
        return true;
    }

    function isRemovable(el) {
        try {
            return el.matches(REMOVABLE_SELECTORS);
        } catch (e) {
            return false;
        }
    }

    function killAds() {
        if (!state.active) return 0;

        let blocked = 0;
        let nodes;

        try {
            nodes = document.querySelectorAll(activeSelectors());
        } catch (e) {
            nodes = [];
        }

        for (const el of nodes) {
            if (seenNodes.has(el)) continue;
            seenNodes.add(el);
            if (isProtected(el)) continue;

            // Un micro-cebo no se oculta ni se elimina: se deja visible. Ocultarlo es justo lo que
            // delata al bloqueador (ABN-041).
            if (isMicroBait(el)) {
                rescueBait(el);
                continue;
            }

            if (state.stealth && !isRemovable(el)) {
                // El CSS ya lo oculta. No tocamos el DOM: así el sitio no puede vernos con
                // un MutationObserver sobre su propio cebo.
                blocked++;
                continue;
            }
            if (removeNode(el)) blocked++;
        }

        // Medios con src de dominio publicitario: son pocos por página, se revisan aparte.
        let media;
        try {
            media = document.querySelectorAll('iframe[src], script[src], embed[src], object[data]');
        } catch (e) {
            media = [];
        }

        for (const el of media) {
            if (seenNodes.has(el)) continue;
            const src = el.getAttribute('src') || el.getAttribute('data') || '';
            if (!isAdDomain(src)) continue;
            seenNodes.add(el);
            trackDomain(src);
            if (removeNode(el)) blocked++;
        }

        if (blocked > 0) {
            pendingAds += blocked;
            scheduleStatsFlush();
            log(state.stealth ? 'ocultos' : 'eliminados', blocked);
        }
        return blocked;
    }

    function scheduleFrame() {
        if (frameScheduled || !state.active) return;
        frameScheduled = true;
        requestAnimationFrame(() => {
            frameScheduled = false;
            const removed = killAds();
            if (removed > 0) {
                emptyPasses = 0;
                interval = CONFIG.baseInterval;
                schedulePass(CONFIG.baseInterval);
            }
        });
    }

    function schedulePass(delay) {
        if (!state.active) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            const removed = killAds();
            if (removed > 0) {
                emptyPasses = 0;
                interval = CONFIG.baseInterval;
            } else {
                emptyPasses += 1;
                interval = Math.min(CONFIG.maxInterval, Math.round(interval * 1.6));
            }
            if (emptyPasses < CONFIG.maxEmptyPasses) schedulePass(interval);
        }, delay);
    }

    function stopPasses() {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        emptyPasses = 0;
        interval = CONFIG.baseInterval;
    }

    // ── Observador de mutaciones ────────────────────────────────────────────

    function onMutations(mutations) {
        if (!state.active) return;
        const selector = activeSelectors();

        for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
                if (node.nodeType !== Node.ELEMENT_NODE) continue;
                if (seenNodes.has(node)) continue;

                let hit = false;
                try {
                    hit = node.matches(selector);
                } catch (e) { /* selector inválido en este contexto */ }

                if (!hit && node.querySelector) {
                    try {
                        hit = node.querySelector(selector) !== null;
                    } catch (e) { hit = false; }
                }

                if (hit || (node.tagName === 'IFRAME' && isAdDomain(node.getAttribute('src') || ''))) {
                    scheduleFrame();
                    // Un muro suele insertarse así: si algo aparece, revisamos también.
                    setTimeout(() => { if (state.active) neutralizeWalls(); }, 300);
                    return;
                }
            }
        }
    }

    function startObserver() {
        if (observer || !state.active || !window.MutationObserver) return;

        observer = new MutationObserver(onMutations);

        const attach = () => {
            const root = document.body || document.documentElement;
            if (!root) {
                setTimeout(attach, 100);
                return;
            }
            observer.observe(root, { childList: true, subtree: true });
        };
        attach();
    }

    function stopObserver() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
    }

    // ── Neutralización de muros (ABN-033) ──────────────────────────────────

    function coversViewport(el) {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;

        const left = Math.max(0, rect.left);
        const top = Math.max(0, rect.top);
        const right = Math.min(window.innerWidth, rect.right);
        const bottom = Math.min(window.innerHeight, rect.bottom);
        if (right <= left || bottom <= top) return false;

        const viewport = Math.max(1, window.innerWidth * window.innerHeight);
        return ((right - left) * (bottom - top)) / viewport >= WALL_MIN_AREA_RATIO;
    }

    function isActuallyOnTop(el) {
        // Refuerzo clave: el elemento debe estar por encima en el centro de la pantalla.
        try {
            const top = document.elementFromPoint(
                Math.round(window.innerWidth / 2),
                Math.round(window.innerHeight / 2)
            );
            return !!top && (top === el || el.contains(top));
        } catch (e) {
            return false;
        }
    }

    function looksLikeAdblockWall(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
        if (el.hasAttribute('data-abn-keep')) return false;

        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        if (style.position !== 'fixed' && style.position !== 'absolute') return false;

        const zIndex = parseInt(style.zIndex, 10);
        if (!Number.isFinite(zIndex) || zIndex < WALL_MIN_Z_INDEX) return false;

        if (!coversViewport(el)) return false;

        const haystack = [
            el.id || '',
            String(el.className || ''),
            (el.getAttribute('aria-label') || ''),
            (el.innerText || '').slice(0, 400),
        ].join(' ');
        if (!WALL_TEXT.test(haystack)) return false;

        return isActuallyOnTop(el);
    }

    function restoreScrolling() {
        for (const target of [document.documentElement, document.body]) {
            if (!target) continue;
            // Solo se limpian los valores que usa un muro para bloquear el scroll.
            if (target.style.overflow === 'hidden') target.style.overflow = '';
            if (target.style.position === 'fixed') {
                target.style.position = '';
                target.style.top = '';
                target.style.height = '';
            }
        }
    }

    function hideWall(el) {
        try {
            el.style.setProperty('display', 'none', 'important');
            el.setAttribute('data-abn-keep', '1');
            return true;
        } catch (e) {
            return false;
        }
    }

    /** Busca y neutraliza muros. Devuelve cuántos ha neutralizado en esta pasada. */
    function neutralizeWalls() {
        if (!state.active || !document.body) return 0;

        const candidates = [];
        for (const child of document.body.children) candidates.push(child);
        // Dos niveles: algunos muros van dentro de un contenedor propio del sitio.
        for (const child of document.body.children) {
            if (child.children && child.children.length) {
                for (const grandchild of child.children) candidates.push(grandchild);
            }
        }

        let neutralized = 0;
        for (const el of candidates) {
            if (!looksLikeAdblockWall(el)) continue;
            if (hideWall(el)) {
                neutralized += 1;
                restoreScrolling();
            }
        }

        if (neutralized > 0) {
            wallsNeutralized += neutralized;
            log('muros neutralizados:', neutralized);
            scheduleStatsFlush();
        }
        return neutralized;
    }

    function scheduleWallScans() {
        for (const delay of WALL_SCAN_DELAYS) {
            setTimeout(() => {
                if (state.active) neutralizeWalls();
            }, delay);
        }
    }

    // ── Estadísticas ────────────────────────────────────────────────────────

    function scheduleStatsFlush() {
        if (statsTimer) return;
        statsTimer = setTimeout(() => {
            statsTimer = null;
            const adsBlocked = pendingAds;
            const domains = Array.from(pendingDomains);
            pendingAds = 0;
            pendingDomains = new Set();
            if (!adsBlocked && !domains.length) return;

            try {
                chrome.runtime.sendMessage({ action: 'updateStats', adsBlocked, domains }, () => void chrome.runtime.lastError);
            } catch (e) { /* extensión recargada */ }
        }, CONFIG.statsFlushDelay);
    }

    // ── Consentimiento (opt-in) ─────────────────────────────────────────────

    /**
     * Activa o desactiva el ocultado por CSS del sitio (ABN-040).
     * Cuando el bloqueo no está activo (pausa, sitio permitido, modo lista sin el sitio),
     * el atributo desactiva todas las reglas de inject.css y rules/cosmetic.css.
     */
    function applyHidingState() {
        const root = document.documentElement;
        if (!root) return;
        // Sin estado confirmado se deja el CSS activo (ocultar es reversible y no rompe nada);
        // solo se desactiva cuando sabemos que el usuario pausó o permitió este sitio.
        if (state.ready && !state.active) {
            root.setAttribute('data-abn-off', '1');
        } else {
            root.removeAttribute('data-abn-off');
        }
    }

    /**
     * Publica el estado de la recuperación del reproductor (ABN-047). `player.js` corre en el mundo
     * MAIN y no puede leer `chrome.storage`, así que recibe el interruptor por atributo (L-26).
     *
     * ABN-057: antes los tres atributos se escribían en **todas** las páginas, siempre, así que
     * `document.documentElement.hasAttribute('data-abn-player')` delataba la extensión. Ahora solo se
     * escribe lo que se aparta de los valores de defecto.
     */
    function applyPlayerState() {
        const root = document.documentElement;
        if (!root) return;
        // ABN-051: en un sitio marcado, las tres funciones de vídeo quedan apagadas.
        const permitido = !state.playerOffForSite;
        const reproductor = permitido && state.playerRecovery;
        const trim = permitido && state.trimBackBuffer ? String(state.trimSeconds || 60) : '';
        const prefetch = permitido && state.prefetchMinutes > 0 ? String(state.prefetchMinutes) : '';
        aplicarAtributo(root, ATTR_MEDIA, reproductor ? '' : 'off');
        aplicarAtributo(root, ATTR_TRIM, trim);
        aplicarAtributo(root, ATTR_PREFETCH, prefetch);
    }

    /** Escribe el atributo solo si aporta información; si no, lo quita. */
    function aplicarAtributo(root, nombre, valor) {
        if (valor) root.setAttribute(nombre, valor);
        else if (root.hasAttribute(nombre)) root.removeAttribute(nombre);
    }

    function applyConsentPreference() {
        const root = document.documentElement;
        if (!root) return;
        if (state.blockConsent) {
            root.setAttribute(CONSENT_ATTR, '1');
        } else {
            root.removeAttribute(CONSENT_ATTR);
        }
    }

    // ── Estado y ciclo de vida ──────────────────────────────────────────────

    function shouldBlock() {
        // Si no se pudo leer el estado, no se toca la página: la capa de red ya bloquea, y actuar
        // a ciegas podía neutralizar muros o borrar nodos en un sitio que el usuario había permitido
        // (causa real de resultados inestables en las pruebas).
        if (!state.ready) return false;
        if (!state.enabled) return false;
        if (state.blocklistMode) {
            if (state.siteMode === 'allow') return false;
            if (state.siteMode === 'block') return true;
            return state.isBlacklisted;
        }
        if (state.siteMode === 'allow') return false;
        if (state.siteMode === 'block') return true;
        if (state.isWhitelisted) return false;
        return true;
    }

    function activateBlocking() {
        if (state.active) return;
        state.active = true;
        killAds();
        startObserver();
        schedulePass(CONFIG.baseInterval);
        scheduleWallScans();
        log('bloqueo activo en', location.hostname);
    }

    function deactivateBlocking() {
        if (!state.active) return;
        state.active = false;
        stopObserver();
        stopPasses();
        applyHidingState();
        log('bloqueo inactivo en', location.hostname);
    }

    function updateBlockingState() {
        applyConsentPreference();
        applyPlayerState();
        if (shouldBlock()) activateBlocking();
        else deactivateBlocking();
        applyHidingState();
    }

    async function loadState() {
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                const response = await chrome.runtime.sendMessage({
                    action: 'getCurrentSiteMode',
                    domain: location.hostname,
                });
                if (response) {
                    applyStateResponse(response);
                    return;
                }
            } catch (e) {
                log('estado no disponible (intento ' + attempt + ')');
            }
            await new Promise((resolve) => setTimeout(resolve, 150));
        }
        log('sin estado tras 2 intentos: la capa DOM no actúa');
    }

    function applyStateResponse(response) {
        {
            state.mode = response.effectiveMode || 'strict';
            state.siteMode = response.siteMode || 'default';
            state.enabled = response.enabled !== false;
            state.isWhitelisted = response.isWhitelisted === true;
            state.isBlacklisted = response.isBlacklisted === true;
            state.blocklistMode = response.blocklistMode === true;
            state.blockConsent = response.blockConsentBanners === true;
            state.stealth = response.stealthMode !== false;
            state.playerRecovery = response.playerRecovery !== false;
            state.trimBackBuffer = response.trimBackBuffer === true;
            state.trimSeconds = response.trimSeconds || 60;
            state.prefetchMinutes = response.prefetchMinutes || 0;
            state.playerOffForSite = response.playerOffForSite === true;
            state.debugLog = response.debugLog === true;
            state.ready = true;
            aplicarLog();
        }
    }

    function onRuntimeMessage(message, sender, sendResponse) {
        // ABN-074: el popup pregunta si este sitio lleva callado. Lo escribe `netwatch.js` en <html>
        // solo mientras hay silencio anómalo; aquí únicamente se lee.
        if (message && message.action === 'getLog') {
            sendResponse({ success: true, lineas: leerLogCompleto() });
            return true;
        }
        if (message && message.action === 'debugChanged') {
            state.debugLog = message.debugLog === true;
            aplicarLog();
            registrar('debug:' + (state.debugLog ? 'on' : 'off'), { url: location.href.slice(0, 100) });
            sendResponse({ success: true });
            return true;
        }
        if (message && message.action === 'getNetState') {
            const crudo = document.documentElement.getAttribute('data-net-silent');
            const segundos = Number(crudo);
            sendResponse({ success: true, netSilent: Number.isFinite(segundos) && segundos > 0 ? segundos : 0 });
            return true;
        }
        switch (message && message.action) {
            case 'stateChanged':
                state.enabled = message.enabled !== false;
                updateBlockingState();
                break;
            case 'modeChanged':
                state.mode = message.mode || 'strict';
                updateBlockingState();
                break;
            case 'blocklistModeChanged':
                state.blocklistMode = message.blocklistMode === true;
                updateBlockingState();
                break;
            case 'consentChanged':
                state.blockConsent = message.blockConsentBanners === true;
                applyConsentPreference();
                break;
            case 'siteSettingsChanged':
                if (message.domain === location.hostname) {
                    state.siteMode = message.siteMode || 'default';
                    updateBlockingState();
                }
                break;
            case 'playerSiteChanged':
                if (message.domain === location.hostname) {
                    state.playerOffForSite = message.disabled === true;
                    applyPlayerState();
                }
                break;
            case 'bufferChanged':
                state.trimBackBuffer = message.trimBackBuffer === true;
                state.trimSeconds = message.trimSeconds || 60;
                state.prefetchMinutes = message.prefetchMinutes || 0;
                applyPlayerState();
                break;
            case 'playerChanged':
                state.playerRecovery = message.playerRecovery !== false;
                applyPlayerState();
                break;
            case 'stealthChanged':
                state.stealth = message.stealthMode !== false;
                seenNodes = new WeakSet();
                if (state.active) killAds();
                break;
            case 'listsChanged':
                loadState().then(updateBlockingState);
                break;
            default:
                return false;
        }
        sendResponse({ success: true });
        return true;
    }

    if (chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener(onRuntimeMessage);
    }

    async function init() {
        if (location.protocol !== 'http:' && location.protocol !== 'https:' && location.protocol !== 'about:' && location.protocol !== 'file:') {
            return;
        }
        await loadState();
        updateBlockingState();

        window.addEventListener('load', () => {
            if (state.active) {
                killAds();
                schedulePass(1500);
            }
        }, { once: true });

        log('v1.2.12 inicializado');
    }

    init();
})();
