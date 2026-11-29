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

// Nitrosen — Service worker.
//
// Es la ÚNICA fuente de verdad del estado y el único sitio que habla con la API de DNR.
// Responsabilidades:
//   1. Mantener el estado en chrome.storage.local (con defaults).
//   2. Traducir el estado a reglas: ruleset estático ON/OFF + reglas dinámicas por dominio.
//   3. Registrar/desregistrar el script de mundo MAIN según el estado (scripts/allowlist).
//   4. Contabilizar bloqueos de red y de DOM sin carreras de escritura.
//
// Ver docs/ARCHITECTURE.md e docs/LESSONS.md (L-02, L-06, L-07, L-08) antes de cambiar esto.

'use strict';

const MODES = {
    STRICT: 'strict',
    RELAXED: 'relaxed',
    CUSTOM: 'custom',
};

const DEFAULT_MODE = MODES.STRICT;
// Rulesets estáticos: el curado a mano + el generado desde EasyList/EasyPrivacy.
// Se activan y desactivan juntos porque representan "el bloqueo de red".
const STATIC_RULESETS = ['ruleset_1', 'ruleset_generated'];
const MAIN_SCRIPT_ID = 'abn-main-injected';

const ALLOW_RULE_PRIORITY = 100;
const SCOPED_BLOCK_BASE_ID = 100000;
const MAX_SCOPED_DOMAINS = 25;
const MAX_DYNAMIC_RULES = 4000;
const MAX_TRACKED_HOSTS = 500;

const STORAGE_KEYS = [
    'enabled', 'mode', 'siteSettings', 'whitelist', 'blacklist',
    'blocklistMode', 'blockConsentBanners', 'stealthMode', 'strictMode', 'playerRecovery',
    'trimBackBuffer', 'trimSeconds', 'prefetchMinutes', 'playerOffSites', 'debugLog', 'stats', 'hosts',
];

const DEFAULT_STATE = {
    enabled: true,
    mode: DEFAULT_MODE,
    siteSettings: {},
    whitelist: [],
    blacklist: [],
    blocklistMode: false,
    blockConsentBanners: false,
    stealthMode: true,
    // Modo estricto: bloquea gestores de consentimiento y fuentes de terceros. Apagado por defecto
    // porque cambia el aspecto del sitio y puede hacer desaparecer su aviso de cookies (ver ADR-014).
    strictMode: false,
    // ABN-047: recuperación del reproductor (pausar al perder red, reanudar al volver, revivir el
    // `error` de JW). Activa por defecto porque solo actúa cuando el reproductor ya está roto.
    playerRecovery: true,
    // ABN-049: liberar el buffer ya visto. Apagado por defecto: rebobinar por debajo del margen
    // obliga a re-descargar (aquí es barato por la caché, en otras webs no).
    trimBackBuffer: false,
    trimSeconds: 60,
    // ABN-048: precargar N minutos a la caché HTTP. Apagado por defecto: consume datos y puede
    // competir por el ancho de banda con la reproducción.
    prefetchMinutes: 0,
    // ABN-051: sitios donde el usuario desactiva las funciones de vídeo (recuperación, recorte y
    // precarga). Un sitio que se lleva mal con los ganchos del reproductor y no queremos desinstalar.
    playerOffSites: [],
    // ABN-075: registro de diagnóstico para ver qué hace la extensión en una web concreta.
    // Apagado por defecto: escribe en la consola y en el DOM, así que no debe estar siempre.
    debugLog: false,
};

// ───────────────────────────────────────────────────────────────────────────
// Estado
// ───────────────────────────────────────────────────────────────────────────

async function getState() {
    const stored = await chrome.storage.local.get(STORAGE_KEYS);
    return {
        enabled: stored.enabled !== false,
        mode: stored.mode || DEFAULT_STATE.mode,
        siteSettings: stored.siteSettings && typeof stored.siteSettings === 'object' ? stored.siteSettings : {},
        whitelist: Array.isArray(stored.whitelist) ? stored.whitelist : [],
        blacklist: Array.isArray(stored.blacklist) ? stored.blacklist : [],
        blocklistMode: stored.blocklistMode === true,
        blockConsentBanners: stored.blockConsentBanners === true,
        strictMode: stored.strictMode === true,
        playerRecovery: stored.playerRecovery !== false,
        trimBackBuffer: stored.trimBackBuffer === true,
        trimSeconds: [30, 60, 120].indexOf(Number(stored.trimSeconds)) !== -1 ? Number(stored.trimSeconds) : 60,
        prefetchMinutes: [0, 5, 10, 20].indexOf(Number(stored.prefetchMinutes)) !== -1 ? Number(stored.prefetchMinutes) : 0,
        playerOffSites: Array.isArray(stored.playerOffSites) ? stored.playerOffSites.slice(0, 200) : [],
        stealthMode: stored.stealthMode !== false,
        debugLog: stored.debugLog === true,
    };
}

async function ensureDefaults() {
    const stored = await chrome.storage.local.get(STORAGE_KEYS);
    const patch = {};
    for (const [key, value] of Object.entries(DEFAULT_STATE)) {
        if (stored[key] === undefined) patch[key] = value;
    }
    if (!stored.stats) {
        patch.stats = { adsBlocked: 0, netBlocked: 0, domBlocked: 0, domainsBlocked: 0, since: new Date().toISOString() };
    }
    if (!Array.isArray(stored.hosts)) patch.hosts = [];
    if (Object.keys(patch).length) await chrome.storage.local.set(patch);
}

function normalizeDomain(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().toLowerCase()
        .replace(/^[a-z]+:\/\//, '')
        .replace(/^www\./, '')
        .split('/')[0]
        .split(':')[0];
}

function isValidDomain(domain) {
    if (!domain || domain.length > 253) return false;
    if (domain === 'localhost') return true;
    return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain);
}

function domainMatches(host, domain) {
    return host === domain || host.endsWith('.' + domain);
}

function hostPatterns(domains) {
    const patterns = [];
    for (const domain of domains) {
        patterns.push(`*://${domain}/*`, `*://*.${domain}/*`);
    }
    return patterns;
}

/** Dominios con excepción explícita del usuario (whitelist + siteSettings allow). */
function allowedDomains(state) {
    const list = new Set(state.whitelist.filter(isValidDomain));
    for (const [domain, mode] of Object.entries(state.siteSettings)) {
        if (mode === 'allow' && isValidDomain(domain)) list.add(domain);
    }
    return Array.from(list);
}

/** Dominios en los que el usuario exige bloqueo (siteSettings block + blacklist en modo lista). */
function forcedBlockDomains(state) {
    const allowed = new Set(allowedDomains(state));
    const list = new Set();
    for (const [domain, mode] of Object.entries(state.siteSettings)) {
        if (mode === 'block' && isValidDomain(domain)) list.add(domain);
    }
    if (state.blocklistMode) {
        for (const domain of state.blacklist) {
            if (isValidDomain(domain)) list.add(domain);
        }
    }
    for (const domain of allowed) list.delete(domain);
    return Array.from(list);
}

// ───────────────────────────────────────────────────────────────────────────
// Capa de red (DNR)
// ───────────────────────────────────────────────────────────────────────────

let staticFiltersPromise = null;

/**
 * Plantilla del modo lista de bloqueo: se usa SOLO el ruleset curado (rules.json).
 * Motivo: el generado tiene ~29k reglas y replicarlas por dominio reventaría el límite
 * de 5000 reglas dinámicas (ver docs/ARCHITECTURE.md y ABN-019).
 */
function loadStaticFilters() {
    if (!staticFiltersPromise) {
        staticFiltersPromise = fetch(chrome.runtime.getURL('rules.json'))
            .then((res) => res.json())
            .then((rules) => rules.filter((rule) => rule && rule.condition && rule.condition.urlFilter))
            .catch((error) => {
                console.error('[Nitrosen] no se pudo leer rules.json:', error);
                return [];
            });
    }
    return staticFiltersPromise;
}

function buildAllowRules(state) {
    return allowedDomains(state).map((domain, index) => ({
        id: index + 1,
        priority: ALLOW_RULE_PRIORITY,
        action: { type: 'allowAllRequests' },
        condition: {
            requestDomains: [domain],
            resourceTypes: ['main_frame', 'sub_frame'],
        },
    }));
}

/**
 * Modo "lista de bloqueo": el ruleset estático se apaga y los filtros se replican
 * acotados por initiatorDomains a los sitios del usuario. Se omite main_frame para
 * no bloquear la navegación del propio sitio.
 */
async function buildScopedBlockRules(state) {
    const domains = forcedBlockDomains(state).slice(0, MAX_SCOPED_DOMAINS);
    if (!domains.length) return { rules: [], domains: 0 };

    const filters = await loadStaticFilters();
    const rules = [];
    let id = SCOPED_BLOCK_BASE_ID;

    for (const domain of domains) {
        for (const filter of filters) {
            if (rules.length >= MAX_DYNAMIC_RULES) break;
            const types = (filter.condition.resourceTypes || []).filter((type) => type !== 'main_frame');
            if (!types.length) continue;
            rules.push({
                id: id++,
                priority: filter.priority || 1,
                action: { type: 'block' },
                condition: {
                    urlFilter: filter.condition.urlFilter,
                    resourceTypes: types,
                    initiatorDomains: [domain],
                },
            });
        }
    }
    return { rules, domains: domains.length };
}

// Gestores de consentimiento (CMP). Bloquearlos evita la petición, pero también puede dejar al sitio
// sin su aviso de cookies: es la razón de que el modo estricto sea opcional.
const CONSENT_MANAGER_DOMAINS = [
    'privacy-center.org', 'privacy-mgmt.com', 'sourcepoint.com', 'sp-prod.net', 'sddan.com',
    'consensu.org', 'onetrust.com', 'cookielaw.org', 'cookiebot.com', 'cookiebot.eu',
    'usercentrics.eu', 'usercentrics.com', 'iubenda.com', 'didomi.io', 'consentmanager.net',
    'quantcast.com', 'trustarc.com', 'termly.io', 'osano.com', 'cookiefirst.com',
];

let strictRuleId = 9000;

/** Reglas dinámicas del modo estricto: CMP + fuentes de terceros. */
function buildStrictRules() {
    strictRuleId = 9000;
    return [
        {
            id: strictRuleId++,
            priority: 2,
            action: { type: 'block' },
            condition: {
                requestDomains: CONSENT_MANAGER_DOMAINS,
                resourceTypes: ['script', 'xmlhttprequest', 'sub_frame', 'ping', 'image'],
            },
        },
        {
            id: strictRuleId++,
            priority: 1,
            action: { type: 'block' },
            condition: {
                // Fuentes servidas por terceros: casi siempre son tipografías de Google o de un CDN.
                resourceTypes: ['font'],
                domainType: 'thirdParty',
            },
        },
    ];
}

async function replaceDynamicRules(rules) {
    try {
        const existing = await chrome.declarativeNetRequest.getDynamicRules();
        await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: existing.map((rule) => rule.id),
            addRules: rules,
        });
    } catch (error) {
        console.error('[Nitrosen] error actualizando reglas dinámicas:', error);
    }
}

async function setStaticRulesetEnabled(enabled) {
    try {
        if (enabled) {
            await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: STATIC_RULESETS });
        } else {
            await chrome.declarativeNetRequest.updateEnabledRulesets({ disableRulesetIds: STATIC_RULESETS });
        }
    } catch (error) {
        console.error('[Nitrosen] error activando los rulesets:', error);
    }
}

async function syncRules(state) {
    if (!state.enabled) {
        await setStaticRulesetEnabled(false);
        await replaceDynamicRules([]);
        return;
    }

    const strict = state.strictMode ? buildStrictRules() : [];

    if (!state.blocklistMode) {
        await setStaticRulesetEnabled(true);
        await replaceDynamicRules([...buildAllowRules(state), ...strict]);
        return;
    }

    await setStaticRulesetEnabled(false);
    const { rules } = await buildScopedBlockRules(state);
    await replaceDynamicRules([...rules, ...strict]);
}

// ───────────────────────────────────────────────────────────────────────────
// Capa MAIN (injected.js) — solo se registra donde debe bloquear
// ───────────────────────────────────────────────────────────────────────────

async function unregisterMainScript() {
    try {
        const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [MAIN_SCRIPT_ID] });
        if (registered && registered.length) {
            await chrome.scripting.unregisterContentScripts({ ids: [MAIN_SCRIPT_ID] });
        }
    } catch (error) {
        console.warn('[Nitrosen] no se pudo desregistrar el script MAIN:', error);
    }
}

async function syncMainScript(state) {
    await unregisterMainScript();
    if (!state.enabled) return;

    const config = {
        id: MAIN_SCRIPT_ID,
        js: ['injected.js', 'snippets.js', 'player.js', 'netwatch.js'],
        matches: ['http://*/*', 'https://*/*'],
        runAt: 'document_start',
        allFrames: true,
        world: 'MAIN',
        persistAcrossSessions: true,
        // Nota: matchOriginAsFallback (about:blank/srcdoc) exige Chrome 119 y aquí el mínimo es 111.
        // Los frames about:blank conservan el bloqueo de red; solo pierden la capa MAIN.
    };

    if (state.blocklistMode) {
        const targets = forcedBlockDomains(state);
        if (!targets.length) return;
        config.matches = hostPatterns(targets.slice(0, MAX_SCOPED_DOMAINS));
    } else {
        const excluded = allowedDomains(state);
        if (excluded.length) config.excludeMatches = hostPatterns(excluded);
    }

    try {
        await chrome.scripting.registerContentScripts([config]);
    } catch (error) {
        console.error('[Nitrosen] no se pudo registrar el script MAIN:', error);
    }
}

// ───────────────────────────────────────────────────────────────────────────
// Sincronización completa
// ───────────────────────────────────────────────────────────────────────────

let syncChain = Promise.resolve();

/** Serializa las sincronizaciones para que dos acciones seguidas no se pisen. */
function syncAll() {
    syncChain = syncChain
        .then(async () => {
            const state = await getState();
            await syncRules(state);
            await syncMainScript(state);
            return state;
        })
        .catch((error) => console.error('[Nitrosen] syncAll:', error));
    return syncChain;
}

function notifyAllTabs(message) {
    chrome.tabs.query({}, (tabs) => {
        for (const tab of tabs) {
            if (!tab.id) continue;
            chrome.tabs.sendMessage(tab.id, message).catch(() => {});
        }
    });
}

// ───────────────────────────────────────────────────────────────────────────
// Estadísticas (sin carreras y con fuente autorizada)
// ───────────────────────────────────────────────────────────────────────────

let statsChain = Promise.resolve();
const lastNetTimestamp = new Map();
// Instante del último reset. Se usa como suelo del cursor de red: sin esto, tras resetear se volvían
// a contar los bloqueos de los últimos ~5 minutos que Chrome aún conserva (ABN-058).
let statsResetAt = 0;

// ABN-071: Chrome limita `getMatchedRules` a MAX_GETMATCHEDRULES_CALLS_PER_INTERVAL (20) cada
// GETMATCHEDRULES_QUOTA_INTERVAL (10 min). El popup refresca cada 1,5 s, así que sin freno la cuota se
// agotaba en ~30 s y el contador de red se quedaba congelado en silencio.
const NET_QUERY_MIN_INTERVAL_MS = 40000;
const lastNetQuery = new Map();
let cuotaAvisada = false;

function emptyStats() {
    return { adsBlocked: 0, netBlocked: 0, domBlocked: 0, domainsBlocked: 0, since: new Date().toISOString() };
}

/**
 * Serializa cualquier mutación de estadísticas: antes esto era get → suma → set desde
 * cada frame y se perdían incrementos (docs/LESSONS.md L-08).
 */
function mutateStats(mutator) {
    statsChain = statsChain
        .then(async () => {
            const stored = await chrome.storage.local.get(['stats', 'hosts']);
            const stats = Object.assign(emptyStats(), stored.stats || {});
            const hosts = new Set(Array.isArray(stored.hosts) ? stored.hosts : []);

            mutator(stats, hosts);

            stats.netBlocked = Math.max(0, stats.netBlocked | 0);
            stats.domBlocked = Math.max(0, stats.domBlocked | 0);
            stats.adsBlocked = stats.netBlocked + stats.domBlocked;
            stats.domainsBlocked = hosts.size;

            await chrome.storage.local.set({
                stats,
                hosts: Array.from(hosts).slice(-MAX_TRACKED_HOSTS),
            });
            return stats;
        })
        .catch((error) => {
            console.error('[Nitrosen] mutateStats:', error);
            return emptyStats();
        });
    return statsChain;
}

let ruleHostMap = null;

// ABN-059: las reglas dinámicas no viven en ningún ruleset estático; se marcan con este prefijo.
const DYNAMIC_RULESET = 'dynamic';

/** Clave única por origen + id. Los `ruleId` se repiten entre rulesets, así que el id solo no vale. */
function ruleKey(rulesetId, ruleId) {
    return (rulesetId || DYNAMIC_RULESET) + ':' + ruleId;
}

/** ruleId → hostname (para traducir los bloqueos de red a dominios). */
async function loadRuleHostMap() {
    if (ruleHostMap) return ruleHostMap;

    const map = new Map();

    // ABN-059: los `ruleId` NO son únicos — cada ruleset numera desde 1. Las 92 reglas curadas usan
    // ids 1..333 y el generado también, así que una clave plana mezclaba ambos mundos y atribuía el
    // bloqueo al host de la otra lista. La clave lleva el ruleset del que sale la regla.
    const resources = (chrome.runtime.getManifest().declarative_net_request || {}).rule_resources || [];
    const idByPath = {};
    for (const resource of resources) idByPath[resource.path] = resource.id;
    const generatedRuleset = idByPath['rules/generated.json'] || 'ruleset_generated';
    const curatedRuleset = idByPath['rules.json'] || 'ruleset_1';

    // 1) Índice compacto id → host que genera tools/build_filters.py: 1,5 MB frente a los 8,3 MB del
    //    ruleset completo. Con 60 000 reglas, parsear el ruleset entero al abrir el popup era caro.
    try {
        const response = await fetch(chrome.runtime.getURL('rules/host-map.json'));
        const indice = await response.json();
        for (const [id, host] of Object.entries(indice)) map.set(ruleKey(generatedRuleset, Number(id)), host);
    } catch (error) {
        console.warn('[Nitrosen] sin índice de hosts: los bloqueos del ruleset generado no podrán atribuirse a un dominio', error);
    }

    // 2) Solo los bloqueos de la lista curada (92 reglas): el índice generado no distingue allow/block,
    //    pero las excepciones del generado llevan ids propios y aquí no se añaden.
    try {
        const response = await fetch(chrome.runtime.getURL('rules.json'));
        const rules = await response.json();
        for (const rule of rules) {
            if (rule.action && rule.action.type !== 'block') continue;
            const match = /^\|\|([a-z0-9.-]+)/i.exec((rule.condition && rule.condition.urlFilter) || '');
            if (match) map.set(ruleKey(curatedRuleset, rule.id), match[1].toLowerCase());
        }
    } catch (error) {
        console.warn('[Nitrosen] no se pudo mapear rules.json', error);
    }

    // 3) Reglas dinámicas (whitelist / modo lista de bloqueo): no pertenecen a ningún ruleset estático.
    try {
        const dynamic = await chrome.declarativeNetRequest.getDynamicRules();
        for (const rule of dynamic) {
            const initiator = rule.condition && rule.condition.initiatorDomains && rule.condition.initiatorDomains[0];
            if (initiator) map.set(ruleKey(DYNAMIC_RULESET, rule.id), initiator.toLowerCase());
        }
    } catch (error) {
        /* sin reglas dinámicas accesibles */
    }

    ruleHostMap = map;
    return map;
}

/**
 * Suma los bloqueos de red de una pestaña desde la última consulta.
 * Limitación conocida: getMatchedRules solo conserva ~5 minutos de historial.
 */
async function recordNetBlocks(tabId) {
    if (typeof tabId !== 'number' || !chrome.declarativeNetRequest.getMatchedRules) return 0;

    try {
        // ABN-071: freno por pestaña antes de tocar la API con cuota.
        const ahoraPeticion = Date.now();
        if (ahoraPeticion - (lastNetQuery.get(tabId) || 0) < NET_QUERY_MIN_INTERVAL_MS) return 0;
        lastNetQuery.set(tabId, ahoraPeticion);

        // Marca de agua: se calcula con lo que la respuesta HA CONTADO y con el reloj de ANTES de la
        // llamada. Antes se guardaba `Date.now()` después: lo bloqueado durante la consulta no venía en
        // la respuesta y quedaba por debajo del `minTimeStamp` siguiente, así que no se contaba nunca.
        const ahora = Date.now();
        const since = Math.max(lastNetTimestamp.get(tabId) || 0, statsResetAt);
        const matched = await chrome.declarativeNetRequest.getMatchedRules({ tabId, minTimeStamp: since });

        const infos = (matched && matched.rulesMatchedInfo) || [];

        let marca = ahora;
        for (const info of infos) {
            const ts = Number(info.timeStamp) || 0;
            if (ts > marca) marca = ts;
        }
        // Con resultados se avanza a `marca + 1`: la siguiente consulta empieza justo después de lo ya
        // contado (evita contar dos veces lo que caiga en el mismo milisegundo). Sin resultados se
        // guarda `ahora`, para no perder la ventana.
        lastNetTimestamp.set(tabId, infos.length ? marca + 1 : ahora);

        if (!infos.length) return 0;

        const map = await loadRuleHostMap();
        const hosts = [];
        for (const info of infos) {
            const rule = info.rule || {};
            const host = rule.ruleId !== undefined ? map.get(ruleKey(rule.rulesetId, rule.ruleId)) : undefined;
            if (host) hosts.push(host);
        }

        await mutateStats((stats, hostSet) => {
            stats.netBlocked += infos.length;
            for (const host of hosts) hostSet.add(host);
        });

        return infos.length;
    } catch (error) {
        // Un fallo de cuota NO significa «no hubo bloqueos»: se avisa una vez y se conserva el contador.
        const mensaje = String((error && error.message) || error);
        if (mensaje.indexOf('MAX_GETMATCHEDRULES_CALLS_PER_INTERVAL') !== -1) {
            if (!cuotaAvisada) {
                cuotaAvisada = true;
                console.warn('[Nitrosen] cuota de getMatchedRules agotada: el contador de red se actualizará más despacio');
            }
        } else {
            console.error('[Nitrosen] recordNetBlocks:', mensaje);
        }
        return 0;
    }
}

// ───────────────────────────────────────────────────────────────────────────
// Mensajes
// ───────────────────────────────────────────────────────────────────────────

const HANDLERS = {
    async getStats(message) {
        if (message && message.tabId !== undefined) {
            await recordNetBlocks(message.tabId);
        }
        const stored = await chrome.storage.local.get(['stats']);
        return Object.assign(emptyStats(), stored.stats || {});
    },

    async resetStats() {
        // El reset entra en la COLA como una mutación más. Si se escribe por fuera, un `mutateStats` ya
        // encolado reescribe los contadores viejos al terminar y los números reaparecen (ABN-058).
        statsResetAt = Date.now();
        lastNetTimestamp.clear();
        const stats = await mutateStats((actual, hosts) => {
            Object.assign(actual, emptyStats());
            hosts.clear();
        });
        return { success: true, stats };
    },

    async getEnabled() {
        const state = await getState();
        return { enabled: state.enabled };
    },

    async setEnabled(message) {
        const enabled = message.enabled !== false;
        await chrome.storage.local.set({ enabled });
        const state = await syncAll();
        notifyAllTabs({ action: 'stateChanged', enabled: state.enabled });
        return { success: true, enabled: state.enabled };
    },

    async getMode() {
        const state = await getState();
        return { mode: state.mode };
    },

    async setMode(message) {
        const requested = message.mode;
        const mode = Object.values(MODES).includes(requested) ? requested : DEFAULT_MODE;
        await chrome.storage.local.set({ mode });
        const state = await syncAll();
        notifyAllTabs({ action: 'modeChanged', mode: state.mode });
        return { success: true, mode: state.mode };
    },

    async getBlocklistMode() {
        const state = await getState();
        return { blocklistMode: state.blocklistMode };
    },

    async setBlocklistMode(message) {
        const blocklistMode = message.blocklistMode === true;
        await chrome.storage.local.set({ blocklistMode });
        const state = await syncAll();
        notifyAllTabs({ action: 'blocklistModeChanged', blocklistMode: state.blocklistMode });
        return { success: true, blocklistMode: state.blocklistMode };
    },

    async getConsentBlocking() {
        const state = await getState();
        return { blockConsentBanners: state.blockConsentBanners };
    },

    async setConsentBlocking(message) {
        const blockConsentBanners = message.blockConsentBanners === true;
        await chrome.storage.local.set({ blockConsentBanners });
        notifyAllTabs({ action: 'consentChanged', blockConsentBanners });
        return { success: true, blockConsentBanners };
    },

    async getPlayerRecovery() {
        const state = await getState();
        return { playerRecovery: state.playerRecovery };
    },

    async setPlayerOffSite(message) {
        const domain = normalizeDomain(message.domain);
        if (!isValidDomain(domain)) return { success: false, error: 'Dominio no válido' };
        const disabled = message.disabled === true;
        const stored = await chrome.storage.local.get(['playerOffSites']);
        const sitios = Array.isArray(stored.playerOffSites) ? stored.playerOffSites.slice() : [];
        const indice = sitios.indexOf(domain);
        if (disabled && indice === -1) sitios.push(domain);
        if (!disabled && indice !== -1) sitios.splice(indice, 1);
        const recortados = sitios.slice(-200);
        await chrome.storage.local.set({ playerOffSites: recortados });
        notifyAllTabs({ action: 'playerSiteChanged', domain, disabled });
        return { success: true, domain, disabled, total: recortados.length };
    },

    // ABN-056: este handler ya NO calcula `playerOffForSite`. Antes usaba una variable `domain` que no
    // existía en su ámbito: con `playerOffSites` vacío el closure nunca se ejecutaba y parecía
    // funcionar; en cuanto el usuario apagaba las funciones de vídeo en un sitio, lanzaba
    // `ReferenceError` y el popup pintaba el recorte y la precarga como apagados. Ese dato por sitio lo
    // devuelve `getCurrentSiteMode`, que es su única fuente.
    async getBufferSettings() {
        const state = await getState();
        return {
            trimBackBuffer: state.trimBackBuffer,
            trimSeconds: state.trimSeconds,
            prefetchMinutes: state.prefetchMinutes,
        };
    },

    // Actualización PARCIAL: se aplica solo lo que llega y se conserva el resto del estado. Antes se
    // reescribían los tres campos con lo que mandara la UI, así que tocar la precarga reseteaba el
    // recorte (`trimBackBuffer:false`) y su ventana a 60 s (L-06, ABN-056).
    async setBufferSettings(message) {
        const state = await getState();
        const trimBackBuffer = typeof message.trimBackBuffer === 'boolean' ? message.trimBackBuffer : state.trimBackBuffer;
        const trimSeconds = [30, 60, 120].indexOf(Number(message.trimSeconds)) !== -1 ? Number(message.trimSeconds) : state.trimSeconds;
        const prefetchMinutes = [0, 5, 10, 20].indexOf(Number(message.prefetchMinutes)) !== -1 ? Number(message.prefetchMinutes) : state.prefetchMinutes;
        await chrome.storage.local.set({ trimBackBuffer, trimSeconds, prefetchMinutes });
        notifyAllTabs({ action: 'bufferChanged', trimBackBuffer, trimSeconds, prefetchMinutes });
        return { success: true, trimBackBuffer, trimSeconds, prefetchMinutes };
    },

    async setPlayerRecovery(message) {
        const playerRecovery = message.playerRecovery !== false;
        await chrome.storage.local.set({ playerRecovery });
        notifyAllTabs({ action: 'playerChanged', playerRecovery });
        return { success: true, playerRecovery };
    },

    async getStrictMode() {
        const state = await getState();
        return { strictMode: state.strictMode };
    },

    async setStrictMode(message) {
        const strictMode = message.strictMode === true;
        await chrome.storage.local.set({ strictMode });
        await syncAll();
        return { success: true, strictMode };
    },

    async getDebugLog() {
        const state = await getState();
        return { debugLog: state.debugLog };
    },

    async setDebugLog(message) {
        const debugLog = message.debugLog === true;
        await chrome.storage.local.set({ debugLog });
        notifyAllTabs({ action: 'debugChanged', debugLog });
        return { success: true, debugLog };
    },

    async getStealthMode() {
        const state = await getState();
        return { stealthMode: state.stealthMode };
    },

    async setStealthMode(message) {
        const stealthMode = message.stealthMode !== false;
        await chrome.storage.local.set({ stealthMode });
        notifyAllTabs({ action: 'stealthChanged', stealthMode });
        return { success: true, stealthMode };
    },

    async getCurrentSiteMode(message) {
        const state = await getState();
        const domain = normalizeDomain(message.domain);
        const siteMode = state.siteSettings[domain] || 'default';
        return {
            globalMode: state.mode,
            siteMode,
            effectiveMode: siteMode === 'default' ? state.mode : siteMode,
            enabled: state.enabled,
            isWhitelisted: state.whitelist.some((entry) => domainMatches(domain, entry)),
            isBlacklisted: state.blacklist.some((entry) => domainMatches(domain, entry)),
            blocklistMode: state.blocklistMode,
            blockConsentBanners: state.blockConsentBanners,
            stealthMode: state.stealthMode,
            strictMode: state.strictMode,
            playerRecovery: state.playerRecovery,
            trimBackBuffer: state.trimBackBuffer,
            trimSeconds: state.trimSeconds,
            prefetchMinutes: state.prefetchMinutes,
            playerOffForSite: state.playerOffSites.some((entrada) => domainMatches(domain, entrada)),
            debugLog: state.debugLog,
        };
    },

    async setSiteMode(message) {
        const domain = normalizeDomain(message.domain);
        const siteMode = ['default', 'allow', 'block'].includes(message.siteMode) ? message.siteMode : 'default';
        if (!isValidDomain(domain)) return { success: false, error: 'Dominio no válido' };

        const stored = await chrome.storage.local.get(['siteSettings']);
        const siteSettings = stored.siteSettings && typeof stored.siteSettings === 'object' ? stored.siteSettings : {};
        if (siteMode === 'default') delete siteSettings[domain];
        else siteSettings[domain] = siteMode;

        await chrome.storage.local.set({ siteSettings });
        const state = await syncAll();
        notifyAllTabs({ action: 'siteSettingsChanged', domain, siteMode });
        return { success: true, siteMode, state: state.siteSettings };
    },

    async updateStats(message) {
        const adsBlocked = Math.max(0, Math.min(10000, Number(message.adsBlocked) || 0));
        const domains = Array.isArray(message.domains) ? message.domains : [];
        if (!adsBlocked && !domains.length) return { success: true };

        await mutateStats((stats, hosts) => {
            stats.domBlocked += adsBlocked;
            for (const domain of domains) {
                const clean = normalizeDomain(domain);
                if (clean && isValidDomain(clean)) hosts.add(clean);
            }
        });
        return { success: true };
    },

    async getLists() {
        const state = await getState();
        return { whitelist: state.whitelist, blacklist: state.blacklist };
    },

    async addToWhitelist(message) {
        return addToList('whitelist', message.domain);
    },

    async removeFromWhitelist(message) {
        return removeFromList('whitelist', message.domain);
    },

    async addToBlacklist(message) {
        return addToList('blacklist', message.domain);
    },

    async removeFromBlacklist(message) {
        return removeFromList('blacklist', message.domain);
    },
};

async function addToList(key, rawDomain) {
    const domain = normalizeDomain(rawDomain);
    if (!isValidDomain(domain)) return { success: false, error: 'Dominio no válido' };

    const stored = await chrome.storage.local.get([key]);
    const list = Array.isArray(stored[key]) ? stored[key] : [];
    if (list.includes(domain)) return { success: false, error: 'Ya está en la lista', list };

    list.push(domain);
    await chrome.storage.local.set({ [key]: list });
    await syncAll();
    notifyAllTabs({ action: 'listsChanged' });
    return { success: true, list };
}

async function removeFromList(key, rawDomain) {
    const domain = normalizeDomain(rawDomain);
    const stored = await chrome.storage.local.get([key]);
    const list = (Array.isArray(stored[key]) ? stored[key] : []).filter((entry) => entry !== domain);
    await chrome.storage.local.set({ [key]: list });
    await syncAll();
    notifyAllTabs({ action: 'listsChanged' });
    return { success: true, list };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const handler = message && HANDLERS[message.action];
    if (!handler) return false;

    Promise.resolve(handler(message, sender)).then(
        (result) => sendResponse(result === undefined ? { success: true } : result),
        (error) => {
            console.error('[Nitrosen] error en', message.action, error);
            sendResponse({ success: false, error: String((error && error.message) || error) });
        }
    );
    return true; // respuesta asíncrona
});

chrome.tabs.onRemoved.addListener((tabId) => {
    lastNetTimestamp.delete(tabId);
    lastNetQuery.delete(tabId);
});

chrome.runtime.onInstalled.addListener(async (details) => {
    console.log('[Nitrosen] instalado/actualizado:', details.reason);
    await ensureDefaults();
    await syncAll();
});

chrome.runtime.onStartup.addListener(async () => {
    await ensureDefaults();
    await syncAll();
});

// Estado inicial al arrancar el service worker (también tras hibernar).
ensureDefaults().then(syncAll).catch((error) => {
    console.error('[Nitrosen] arranque:', error);
});
