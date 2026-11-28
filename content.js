/**
 * ╔═══════════════════════════════════════════════════════════════╗
 * ║  AdBlockNitro v1.2.0                                          ║
 * ║  Copyright (c) 2026 Ajotaz — https://ajotaz.com               ║
 * ║  Contact: contact@ajotaz.com                                  ║
 * ║  GitHub: https://github.com/Ajotaz/AdBlockNitro               ║
 * ║  Licensed under the AdBlockNitro License Agreement.           ║
 * ║  See LICENSE for full terms.                                  ║
 * ╚═══════════════════════════════════════════════════════════════╝
 */

// AdBlockNitro — Capa 2: limpieza del DOM.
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
        if (CONFIG.debug) console.debug('[AdBlockNitro]', ...args);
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
        log('bloqueo activo en', location.hostname);
    }

    function deactivateBlocking() {
        if (!state.active) return;
        state.active = false;
        stopObserver();
        stopPasses();
        log('bloqueo inactivo en', location.hostname);
    }

    function updateBlockingState() {
        applyConsentPreference();
        if (shouldBlock()) activateBlocking();
        else deactivateBlocking();
    }

    async function loadState() {
        try {
            const response = await chrome.runtime.sendMessage({
                action: 'getCurrentSiteMode',
                domain: location.hostname,
            });
            if (!response) return;

            state.mode = response.effectiveMode || 'strict';
            state.siteMode = response.siteMode || 'default';
            state.enabled = response.enabled !== false;
            state.isWhitelisted = response.isWhitelisted === true;
            state.isBlacklisted = response.isBlacklisted === true;
            state.blocklistMode = response.blocklistMode === true;
            state.blockConsent = response.blockConsentBanners === true;
            state.stealth = response.stealthMode !== false;
            state.ready = true;
        } catch (e) {
            log('no se pudo cargar el estado; se mantiene el bloqueo por defecto');
        }
    }

    function onRuntimeMessage(message, sender, sendResponse) {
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

        log('v1.2.0 inicializado');
    }

    init();
})();
