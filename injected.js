/**
 * ╔═══════════════════════════════════════════════════════════════╗
 * ║  AdBlockNitro v1.2.10                                          ║
 * ║  Copyright (c) 2026 Ajotaz — https://ajotaz.com               ║
 * ║  Contact: contact@ajotaz.com                                  ║
 * ║  GitHub: https://github.com/Ajotaz/AdBlockNitro               ║
 * ║  Licensed under the AdBlockNitro License Agreement.           ║
 * ║  See LICENSE for full terms.                                  ║
 * ╚═══════════════════════════════════════════════════════════════╝
 */

// AdBlockNitro — Capa 3: neutralización de APIs de publicidad y seguimiento.
//
// IMPORTANTE: este archivo se ejecuta en el mundo MAIN de la página. Lo registra el
// service worker con chrome.scripting.registerContentScripts({ world: 'MAIN' }) y solo
// mientras el bloqueo está activo para ese sitio: las excepciones por dominio se aplican
// con excludeMatches, así que aquí nunca hay que "preguntar" si toca bloquear.
// Si se declarara como content script normal correría en un mundo aislado y NINGUNO de
// estos parches afectaría a la página (docs/LESSONS.md L-01).
//
// Lo que NO se toca a propósito (docs/LESSONS.md L-05):
//   · captchas: grecaptcha, hcaptcha, turnstile  → rompen logins y formularios
//   · consentimiento: __tcfapi, __gpp, Cookiebot, UC_UI, _sp_ → los gestiona el CMP del sitio

(function () {
    'use strict';

    function noop() {}
    function noopZero() { return 0; }
    function noopTrue() { return true; }
    function noopPromise() { return Promise.resolve(); }
    function noopPromiseNull() { return Promise.resolve(null); }
    function noopPromiseArr() { return Promise.resolve([]); }
    function noopPromiseObject() { return Promise.resolve({ id: 'blocked', version: 'blocked' }); }

    /**
     * Asigna un global de forma NO enumerable.
     *
     * Importancia crítica (verificado en cuevana3v.pro): si las propiedades son enumerables, un
     * sitio puede hacer `Object.keys(window).filter(k => /adblock/i.test(k))` y detectarnos sin
     * comprobar nada más. Con `enumerable: false`, `window.canRunAds` se sigue leyendo igual pero
     * no aparece al enumerar.
     */
    function setGlobal(name, value) {
        try {
            Object.defineProperty(window, name, {
                value: value,
                configurable: true,
                writable: true,
                enumerable: false,
            });
        } catch (e) {
            try {
                window[name] = value;
            } catch (e2) { /* página hostil: se ignora */ }
        }
    }

    /** Convierte un global en cola (array con push no-op) y devuelve ese array. */
    function queueGlobal(name) {
        var queue;
        try {
            queue = Array.isArray(window[name]) ? window[name] : [];
        } catch (e) {
            queue = [];
        }
        try {
            queue.push = noop;
        } catch (e) { /* noop */ }
        setGlobal(name, queue);
        return queue;
    }

    /** Devuelve el objeto global existente o crea uno vacío. */
    function existingGlobal(name) {
        var value;
        try {
            value = window[name];
        } catch (e) {
            value = undefined;
        }
        if (!value || typeof value !== 'object') {
            value = {};
            setGlobal(name, value);
        }
        return value;
    }

    /** Sustituye métodos de un objeto existente sin borrar el resto de su API. */
    function stubMethods(target, methodNames) {
        if (!target || typeof target !== 'object') return;
        for (var i = 0; i < methodNames.length; i++) {
            var method = methodNames[i];
            try {
                target[method] = noop;
            } catch (e) { /* noop */ }
        }
    }

    // ─────────────────────────────────────────────────────────────
    // Google Publisher Tag (GPT)
    // ─────────────────────────────────────────────────────────────
    try {
        var gpt = existingGlobal('googletag');
        if (Array.isArray(gpt.cmd)) gpt.cmd.push = noop;
        else gpt.cmd = { push: noop };

        var slotStub = function () {
            var slot = {
                addService: function () { return slot; },
                setTargeting: function () { return slot; },
                clearTargeting: function () { return slot; },
                setCategoryExclusion: function () { return slot; },
                clearCategoryExclusions: function () { return slot; },
                setCollapseEmptyDiv: function () { return slot; },
                setForceSafeFrame: function () { return slot; },
                getSlotElementId: function () { return ''; },
            };
            return slot;
        };

        gpt.pubads = function () {
            return {
                refresh: noop,
                display: noop,
                collapseEmptyDivs: noop,
                enableSingleRequest: noop,
                setTargeting: noop,
                clearTargeting: noop,
                setCategoryExclusion: noop,
                clearCategoryExclusions: noop,
                setCookieOptions: noop,
                setTagForChildDirectedTreatment: noop,
                clearTagForChildDirectedTreatment: noop,
                setVideoContent: noop,
                setForceSafeFrame: noop,
                setSafeFrameConfig: noop,
                addEventListener: noop,
                getSlots: function () { return []; },
            };
        };
        gpt.enableServices = noop;
        gpt.defineSlot = slotStub;
        gpt.defineOutOfPageSlot = slotStub;
        gpt.defineUnit = slotStub;
        gpt.destroySlots = noopTrue;
        gpt.display = noop;
        gpt.companionAds = function () { return { setRefreshUnfilledSlots: noop }; };
        gpt.sizeMapping = function () {
            return { addSize: function () { return this; }, build: function () { return []; } };
        };
        gpt.apiReady = true;
        gpt.pubadsReady = true;
    } catch (e) { /* noop */ }

    // ─────────────────────────────────────────────────────────────
    // Google Funding Choices (muro de consentimiento de AdSense)
    // ─────────────────────────────────────────────────────────────
    try {
        var fc = existingGlobal('googlefc');
        if (Array.isArray(fc.callbackQueue)) fc.callbackQueue.push = noop;
        else fc.callbackQueue = { push: noop };
        fc.getConsentStatus = function () { return 2; };
        fc.getConsentedProviderIds = function () { return []; };
        fc.getInitialConsentStatus = function () { return 2; };
        fc.getUpdateConsentStatus = function () { return 2; };
        fc.showRevocationMessage = noop;
    } catch (e) { /* noop */ }

    // ─────────────────────────────────────────────────────────────
    // Analítica y píxeles de terceros
    // ─────────────────────────────────────────────────────────────
    try {
        setGlobal('gtag', noop);
        queueGlobal('dataLayer');
        setGlobal('ga', noop);
        setGlobal('GoogleAnalyticsObject', 'ga');
    } catch (e) { /* noop */ }

    try { setGlobal('fbq', noop); setGlobal('_fbq', noop); setGlobal('facebookPixel', noop); } catch (e) {}
    try { setGlobal('twq', noop); } catch (e) {}
    try { setGlobal('uetq', { push: noop }); } catch (e) {}
    try { setGlobal('_linkedin_data_partner_ids', []); setGlobal('lintrk', noop); } catch (e) {}
    try { setGlobal('pintrk', noop); } catch (e) {}
    try { setGlobal('ttq', noop); } catch (e) {}
    try { setGlobal('snaptr', noop); } catch (e) {}
    try { setGlobal('rdt', noop); } catch (e) {}
    try { queueGlobal('criteo_q'); } catch (e) {}
    try { setGlobal('OutbrainPermaConf', {}); } catch (e) {}
    try { queueGlobal('_taboola'); } catch (e) {}
    try { setGlobal('MGIDWidget', noop); } catch (e) {}
    try {
        setGlobal('adroll_adv_id', '');
        setGlobal('adroll_pix_id', '');
        setGlobal('__adroll_loaded', true);
        queueGlobal('adroll');
    } catch (e) {}
    try { setGlobal('amzn_assoc_placement', ''); setGlobal('amzn_assoc_tracking_id', ''); } catch (e) {}

    try { setGlobal('hj', noop); setGlobal('_hjSettings', { hjid: 0, hjsv: 0 }); } catch (e) {}
    try {
        setGlobal('mixpanel', {
            track: noop, identify: noop, register: noop, reset: noop, opt_out_tracking: noop,
            people: { set: noop, track: noop, increment: noop },
        });
    } catch (e) {}
    try {
        setGlobal('analytics', {
            track: noop, page: noop, identify: noop, group: noop, alias: noop,
            ready: noop, on: noop, once: noop, off: noop, load: noop,
        });
    } catch (e) {}
    try {
        setGlobal('amplitude', {
            getInstance: function () {
                return { init: noop, logEvent: noop, setUserId: noop, setUserProperties: noop, setOptOut: noop };
            },
        });
    } catch (e) {}
    try { setGlobal('heap', { track: noop, identify: noop, addUserProperties: noop }); } catch (e) {}
    try { queueGlobal('_paq'); setGlobal('Matomo', {}); setGlobal('Piwik', {}); } catch (e) {}
    try { queueGlobal('_qevents'); setGlobal('__qc', noop); } catch (e) {}
    try { queueGlobal('_comscore'); setGlobal('COMSCORE', { beacon: noop }); } catch (e) {}

    // ─────────────────────────────────────────────────────────────
    // Verificación de anuncios (viewability / fraude)
    // ─────────────────────────────────────────────────────────────
    try { setGlobal('moatApi', { dispatchEvent: noop }); } catch (e) {}
    try { setGlobal('dvObj', { publish: noop }); } catch (e) {}

    // ─────────────────────────────────────────────────────────────
    // Google AdSense
    // ─────────────────────────────────────────────────────────────
    try {
        var adsbygoogle = queueGlobal('adsbygoogle');
        try {
            adsbygoogle.loaded = true;
            adsbygoogle.cmd = adsbygoogle.cmd || [];
            adsbygoogle.cmd.push = noop;
        } catch (e) { /* noop */ }
    } catch (e) { /* noop */ }

    // ─────────────────────────────────────────────────────────────
    // Defuser de detección (ABN-032)
    //
    // Un cebo de tipo script comprueba variables como `canRunAds` o el objeto de un detector
    // comercial (BlockAdBlock / FuckAdBlock). Si no existen, el sitio concluye que bloqueas
    // (docs/ANTI-ADBLOCK.md §1.B). Aquí se responde "todo va bien" sin tocar métricas del DOM.
    // ─────────────────────────────────────────────────────────────

    /** Oculta que la función está parcheada (el sitio puede leer Function.prototype.toString). */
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

    /** Objeto con la API que esperan BlockAdBlock / FuckAdBlock: nunca detecta. */
    function createDetectorStub() {
        var handlers = { detected: [], notDetected: [] };
        var api = {
            checkOnLoad: false,
            resetOnEnd: false,
            onDetected: function (cb) {
                if (typeof cb === 'function') handlers.detected.push(cb);
                return api;
            },
            onNotDetected: function (cb) {
                if (typeof cb === 'function') handlers.notDetected.push(cb);
                return api;
            },
            on: function (detected, cb) {
                if (detected === false || detected === undefined) api.onNotDetected(cb);
                return api;
            },
            check: function () {
                setTimeout(function () {
                    for (var i = 0; i < handlers.notDetected.length; i++) {
                        try { handlers.notDetected[i](); } catch (e) { /* noop */ }
                    }
                }, 0);
                return false;
            },
            clearEvent: function () { return api; },
            setOption: function () { return api; },
            getOption: function () { return undefined; },
            emitEvent: noop,
            emit: noop,
        };
        return api;
    }

    try {
        // Variables de cebo más habituales.
        setGlobal('canRunAds', true);
        setGlobal('adsBlocked', false);
        setGlobal('ads_blocked', false);
        setGlobal('adblock', false);
        setGlobal('adBlockDetected', false);
        setGlobal('adblockDetected', false);
        setGlobal('isAdBlockActive', false);
        setGlobal('adblockIsActive', false);

        // Funciones de comprobación: devuelven "no hay bloqueo".
        var noBlock = maskNative(function () { return false; });
        setGlobal('checkAdBlock', noBlock);
        setGlobal('checkAdblock', noBlock);
        setGlobal('detectAdBlock', noBlock);
        setGlobal('isAdBlockEnabled', noBlock);
        setGlobal('adBlockEnabled', noBlock);
        setGlobal('canShowAds', maskNative(function () { return true; }));

        // Constructores de detectores comerciales.
        var DetectorStub = maskNative(function BlockAdBlock() {
            return createDetectorStub();
        });
        setGlobal('BlockAdBlock', DetectorStub);
        setGlobal('FuckAdBlock', DetectorStub);
        setGlobal('blockAdBlock', createDetectorStub());
        setGlobal('fuckAdBlock', createDetectorStub());
    } catch (e) { /* noop */ }

    // ─────────────────────────────────────────────────────────────
    // Subastas y SSP/DSP
    // ─────────────────────────────────────────────────────────────
    try {
        var pbjs = existingGlobal('pbjs');
        if (Array.isArray(pbjs.que)) pbjs.que.push = noop;
        else pbjs.que = { push: noop };
        pbjs.requestBids = noop;
        pbjs.setConfig = noop;
        pbjs.addAdUnits = noop;
        pbjs.mergeBidderConfig = noop;
    } catch (e) { /* noop */ }

    try {
        setGlobal('SmartAdServerAjax', noop);
        var sas = existingGlobal('sas');
        if (Array.isArray(sas.cmd)) sas.cmd.push = noop;
        sas.call = noop;
        sas.render = noop;
        sas.setup = noop;
    } catch (e) {}

    try {
        var apntag = existingGlobal('apntag');
        if (Array.isArray(apntag.anq)) apntag.anq.push = noop;
        apntag.loadTags = noop;
        apntag.showTag = noop;
        apntag.refresh = noop;
    } catch (e) {}

    try {
        var rubicon = existingGlobal('rubicontag');
        if (Array.isArray(rubicon.cmd)) rubicon.cmd.push = noop;
        rubicon.run = noop;
    } catch (e) {}

    try {
        var medianet = existingGlobal('medianet');
        if (Array.isArray(medianet.cmd)) medianet.cmd.push = noop;
        medianet.versionId = '';
        medianet.crid = '';
        medianet.chnm = '';
    } catch (e) {}

    try {
        queueGlobal('OX_dfp_ads');
        setGlobal('OX_dfp_options', {});
        queueGlobal('OX_ads');
    } catch (e) {}

    try {
        setGlobal('ezstandalone', {
            define: function () { return { render: noop }; },
            enabled: false,
            cmd: { push: noop },
        });
    } catch (e) {}

    try { var mv = existingGlobal('mediavine'); if (Array.isArray(mv.cmd)) mv.cmd.push = noop; } catch (e) {}
    try { var at = existingGlobal('adthrive'); if (Array.isArray(at.cmd)) at.cmd.push = noop; } catch (e) {}
    try { setGlobal('nitroAds', { createAd: noop, addUserToken: noop, queue: { push: noop } }); } catch (e) {}
    try {
        var admiral = existingGlobal('admiral');
        if (Array.isArray(admiral.d)) admiral.d.push = noop;
        else admiral.d = { push: noop };
    } catch (e) {}

    // ─────────────────────────────────────────────────────────────
    // Fingerprinting
    // ─────────────────────────────────────────────────────────────
    try {
        setGlobal('FingerprintJS', {
            load: function () {
                return Promise.resolve({
                    get: function () { return Promise.resolve({ visitorId: 'blocked' }); },
                });
            },
        });
    } catch (e) {}

    try {
        setGlobal('Fingerprint2', { get: function (cb) { if (typeof cb === 'function') cb('blocked', []); } });
    } catch (e) {}

    try {
        var ClientJS = function () {};
        ClientJS.prototype.getFingerprint = function () { return 'blocked'; };
        ClientJS.prototype.getBrowserData = function () { return {}; };
        setGlobal('ClientJS', ClientJS);
    } catch (e) {}

    // ─────────────────────────────────────────────────────────────
    // APIs de privacidad del navegador
    // ─────────────────────────────────────────────────────────────
    try { if ('browsingTopics' in Document.prototype) Document.prototype.browsingTopics = noopPromiseArr; } catch (e) {}
    try { if ('getTopics' in Document.prototype) Document.prototype.getTopics = noopPromiseArr; } catch (e) {}
    try { if ('interestCohort' in Document.prototype) Document.prototype.interestCohort = noopPromiseObject; } catch (e) {}
    try {
        if ('attributionReporting' in HTMLAnchorElement.prototype) {
            Object.defineProperty(HTMLAnchorElement.prototype, 'attributionReporting', {
                get: function () { return {}; },
                set: noop,
                configurable: true,
            });
        }
    } catch (e) {}
    try {
        if ('sharedStorage' in window) {
            setGlobal('sharedStorage', {
                run: noopPromise,
                selectURL: function () { return Promise.resolve(0); },
                set: noopPromise,
                append: noopPromise,
                clear: noopPromise,
                delete: noopPromise,
                worklet: noopPromise,
            });
        }
    } catch (e) {}
    try {
        if ('joinAdInterestGroup' in navigator) navigator.joinAdInterestGroup = noopPromise;
        if ('leaveAdInterestGroup' in navigator) navigator.leaveAdInterestGroup = noopPromise;
        if ('runAdAuction' in navigator) navigator.runAdAuction = noopPromiseNull;
        if ('updateAdInterestGroups' in navigator) navigator.updateAdInterestGroups = noop;
    } catch (e) {}
    try { if ('getInterestGroupAdAuctionData' in navigator) navigator.getInterestGroupAdAuctionData = noopPromiseNull; } catch (e) {}

    try {
        console.debug('[AdBlockNitro] capa MAIN activa (APIs de publicidad neutralizadas)');
    } catch (e) { /* noop */ }
})();
