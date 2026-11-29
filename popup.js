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

// Nitrosen — Popup.
//
// Reglas que aplica este archivo:
//   · No modificar listas como efecto colateral de otra acción (docs/LESSONS.md L-06).
//   · Recargar la pestaña cuando cambie algo que afecte al registro del script MAIN.
//   · Pintar datos del usuario con textContent, nunca con innerHTML (L-11).

'use strict';

document.addEventListener('DOMContentLoaded', async () => {
    const el = (id) => document.getElementById(id);

    const nodes = {
        toggle: el('enabled-toggle'),
        blocklistToggle: el('blocklist-toggle'),
        blocklistDesc: el('blocklist-desc'),
        consentToggle: el('consent-toggle'),
        consentDesc: el('consent-desc'),
        stealthToggle: el('stealth-toggle'),
        debugToggle: el('debug-toggle'),
        debugCopy: el('debug-copy'),
        debugOut: el('debug-out'),
    strictToggle: el('strict-toggle'),
    strictDesc: el('strict-desc'),
    playerToggle: el('player-toggle'),
    playerDesc: el('player-desc'),
    playerSiteRow: el('player-site-row'),
    playerSiteToggle: el('player-site-toggle'),
    playerSiteDesc: el('player-site-desc'),
    trimToggle: el('trim-toggle'),
    trimDesc: el('trim-desc'),
    prefetchToggle: el('prefetch-toggle'),
    prefetchDesc: el('prefetch-desc'),
    prefetchMinutes: el('prefetch-minutes'),
        stealthDesc: el('stealth-desc'),
        statusText: el('status-text'),
        statusDot: document.querySelector('.status-dot'),
        adsBlocked: el('ads-blocked'),
        domainsBlocked: el('domains-blocked'),
        sinceDate: el('since-date'),
        statsBreakdown: el('stats-breakdown'),
        btnReset: el('btn-reset'),
        modeDesc: el('mode-desc'),
        settingsBtn: el('settings-btn'),
        settingsOverlay: el('settings-overlay'),
        settingsClose: el('settings-close'),
        siteCard: el('site-card'),
        siteDomain: el('site-domain'),
        siteBadge: el('site-badge'),
        netWarning: el('net-warning'),
        netWarningText: el('net-warning-text'),
        netReload: el('net-reload'),
        whitelistInput: el('whitelist-input'),
        whitelistAdd: el('whitelist-add'),
        whitelistList: el('whitelist-list'),
        blacklistInput: el('blacklist-input'),
        blacklistAdd: el('blacklist-add'),
        blacklistList: el('blacklist-list'),
        appVersion: el('app-version'),
        footerVersion: el('footer-version'),
    };

    const modePills = document.querySelectorAll('.mode-pill');
    const siteBtns = document.querySelectorAll('.site-btn');

    let currentDomain = '';
    let currentMode = 'strict';
    let blocklistMode = false;
    let currentTabId = null;
    let statsTimer = null;

    const MODE_DESCRIPTIONS = {
        strict: 'Máxima protección: anuncios, trackers y redes de subastas.',
        relaxed: 'Solo anuncios evidentes: Google Ads, banners y pop-ups.',
        custom: 'Ajusta cada sitio a mano (permitir / bloquear / defecto).',
    };

    // ── Utilidades ──────────────────────────────────────────────────────────

    function send(message) {
        return new Promise((resolve, reject) => {
            try {
                chrome.runtime.sendMessage(message, (response) => {
                    const error = chrome.runtime.lastError;
                    if (error) reject(new Error(error.message));
                    else resolve(response);
                });
            } catch (e) {
                reject(e);
            }
        });
    }

    async function reloadTab() {
        if (!currentTabId) return;
        try {
            await chrome.tabs.reload(currentTabId);
        } catch (e) { /* pestaña cerrada o no recargable */ }
    }

    function formatNumber(num) {
        const value = Number(num) || 0;
        if (value >= 1000000) return (value / 1000000).toFixed(1) + 'M';
        if (value >= 1000) return (value / 1000).toFixed(1) + 'K';
        return String(value);
    }

    function setStatus(enabled, failed) {
        if (!nodes.statusText) return;
        if (failed) {
            nodes.statusText.textContent = 'No se pudo conectar con la extensión';
            nodes.statusDot.classList.remove('active');
            return;
        }
        nodes.statusText.textContent = enabled ? 'Protección activa' : 'Protección pausada';
        nodes.statusDot.classList.toggle('active', enabled);
    }

    function applyVersion() {
        const version = chrome.runtime.getManifest().version;
        if (nodes.appVersion) nodes.appVersion.textContent = 'v' + version;
        if (nodes.footerVersion) nodes.footerVersion.textContent = version;
    }

    // ── Carga de estado ─────────────────────────────────────────────────────

    /** Pide a la pestaña activa el registro unificado (MAIN + content) y lo formatea para copiar. */
    async function recogerLog() {
        if (!currentTabId) return '';
        try {
            const respuesta = await chrome.tabs.sendMessage(currentTabId, { action: 'getLog' });
            const lineas = (respuesta && respuesta.lineas) || [];
            return lineas.map((linea) => {
                const hora = new Date(linea.at || Date.now()).toLocaleTimeString('es-ES', { hour12: false });
                const datos = linea.d === undefined || linea.d === null ? '' : ' ' + JSON.stringify(linea.d);
                return hora + ' [' + (linea.f || '?') + '] ' + linea.m + datos;
            }).join('\n');
        } catch (e) {
            return '';
        }
    }

    async function loadState() {
        const [enabledResponse, blocklistResponse, modeResponse, consentResponse, stealthResponse, debugResponse, strictResponse, playerResponse, bufferResponse] = await Promise.all([
            send({ action: 'getEnabled' }),
            send({ action: 'getBlocklistMode' }),
            send({ action: 'getMode' }),
            send({ action: 'getConsentBlocking' }),
            send({ action: 'getStealthMode' }),
        send({ action: 'getDebugLog' }),
        send({ action: 'getStrictMode' }),
        send({ action: 'getPlayerRecovery' }),
        send({ action: 'getBufferSettings' }),
        ]);

        nodes.toggle.checked = enabledResponse.enabled !== false;
        setStatus(nodes.toggle.checked, false);

        blocklistMode = blocklistResponse.blocklistMode === true;
        nodes.blocklistToggle.checked = blocklistMode;
        updateBlocklistDesc();

        currentMode = modeResponse.mode || 'strict';
        updateModeUI(currentMode);

        const blockConsent = consentResponse.blockConsentBanners === true;
        nodes.consentToggle.checked = blockConsent;
        updateConsentDesc(blockConsent);

        const stealth = stealthResponse.stealthMode !== false;
        nodes.stealthToggle.checked = stealth;
        updateStealthDesc(stealth);

        if (nodes.debugToggle) nodes.debugToggle.checked = !!(debugResponse && debugResponse.debugLog === true);

        const strict = strictResponse && strictResponse.strictMode === true;
        nodes.strictToggle.checked = strict;
        updateStrictDesc(strict);

        const playerRecovery = !playerResponse || playerResponse.playerRecovery !== false;
        nodes.playerToggle.checked = playerRecovery;
        updatePlayerDesc(playerRecovery);

        const buffer = bufferResponse || {};
        nodes.trimToggle.checked = buffer.trimBackBuffer === true;
        updateTrimDesc(buffer.trimBackBuffer === true);
        const minutos = Number(buffer.prefetchMinutes) || 0;
        nodes.prefetchToggle.checked = minutos > 0;
        nodes.prefetchMinutes.value = String(minutos > 0 ? minutos : 10);
        updatePrefetchDesc(minutos);
    }

    function updateBlocklistDesc() {
        nodes.blocklistDesc.textContent = blocklistMode
            ? 'Activado: solo bloquea en los sitios de la lista negra (máx. 25). El resto queda libre en red y DOM.'
            : 'Desactivado: bloquea en todas las webs excepto las que pongas en la lista blanca.';
        nodes.blocklistDesc.style.color = blocklistMode ? 'var(--accent-text)' : 'var(--text-muted)';
    }

    function updateConsentDesc(active) {
        nodes.consentDesc.textContent = active
            ? 'Activado: se ocultan los banners de cookies (no se acepta nada automáticamente).'
            : 'Desactivado: los banners de cookies se muestran con normalidad.';
        nodes.consentDesc.style.color = active ? 'var(--accent-text)' : 'var(--text-muted)';
    }

    function updateTrimDesc(active) {
    nodes.trimDesc.textContent = active
        ? 'Activado: se libera el vídeo ya reproducido (los últimos 60 s se conservan). Rebobinar más atrás vuelve a descargar. No amplía el buffer por delante.'
        : 'Apagado por defecto. Rebobinar por debajo del margen vuelve a descargar esos segundos.';
    nodes.trimDesc.style.color = active ? 'var(--accent-text)' : 'var(--text-muted)';
}

function updatePrefetchDesc(minutos) {
    nodes.prefetchDesc.textContent = minutos > 0
        ? 'Activado: guarda ' + minutos + ' min por delante en la caché. Solo con buena conexión y sin ahorro de datos; se pausa si el reproductor necesita el ancho de banda.'
        : 'Apagado por defecto. Consume datos antes de que los necesites y solo se activa con buena conexión.';
    nodes.prefetchDesc.style.color = minutos > 0 ? 'var(--accent-text)' : 'var(--text-muted)';
}

function updatePlayerDesc(active) {
    nodes.playerDesc.textContent = active
        ? 'Activado: si el vídeo se queda cargando para siempre por un corte de red, se recupera solo en el mismo minuto. No sube la velocidad de tu conexión ni cambia la calidad del vídeo.'
        : 'Desactivado: si el reproductor falla por un corte de red, se quedará en error hasta que recargues la página.';
    nodes.playerDesc.style.color = active ? 'var(--accent-text)' : 'var(--text-muted)';
}

function updateStrictDesc(active) {
    nodes.strictDesc.textContent = active
        ? 'Activado: se bloquean los gestores de consentimiento y las fuentes de terceros. Si un sitio se ve raro, desactívalo aquí.'
        : 'Desactivado: tu navegador sigue pidiendo esos recursos. Al activarlo se ahorran datos, pero el aviso de cookies del sitio puede no aparecer y la tipografía puede cambiar.';
    nodes.strictDesc.style.color = active ? 'var(--accent-text)' : 'var(--text-muted)';
}

function updateStealthDesc(active) {
        nodes.stealthDesc.textContent = active
            ? 'Activado: los anuncios se ocultan con CSS y se quedan en el DOM (más difícil de detectar).'
            : 'Desactivado: los anuncios se eliminan del DOM (más limpio, pero un sitio puede detectarlo).';
        nodes.stealthDesc.style.color = active ? 'var(--accent-text)' : 'var(--text-muted)';
    }

    function updateModeUI(mode) {
        modePills.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === mode));
        nodes.modeDesc.textContent = MODE_DESCRIPTIONS[mode] || MODE_DESCRIPTIONS.strict;
    }

    function updatePlayerSiteUI(info) {
        if (!nodes.playerSiteRow) return;
        const desactivado = !!(info && info.playerOffForSite);
        nodes.playerSiteToggle.checked = !desactivado;
        nodes.playerSiteDesc.textContent = desactivado
            ? 'Desactivadas en este sitio: el reproductor se comporta como sin la extensión.'
            : 'Recuperación, recorte y precarga en este sitio';
        nodes.playerSiteDesc.style.color = desactivado ? 'var(--text-muted)' : 'var(--accent-text)';
    }

    function updateSiteUI(siteMode, info) {
        siteBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.action === siteMode));
        nodes.siteBadge.className = 'site-badge';

        if (siteMode === 'block') {
            nodes.siteBadge.textContent = 'Bloqueado';
            nodes.siteBadge.classList.add('blocked');
            return;
        }
        if (siteMode === 'allow') {
            nodes.siteBadge.textContent = 'Permitido';
            nodes.siteBadge.classList.add('allowed');
            return;
        }
        if (blocklistMode) {
            if (info && info.isBlacklisted) {
                nodes.siteBadge.textContent = 'En lista de bloqueo';
                nodes.siteBadge.classList.add('blocked');
            } else {
                nodes.siteBadge.textContent = 'Libre (no en la lista)';
            }
            return;
        }
        if (info && info.isWhitelisted) {
            nodes.siteBadge.textContent = 'En lista de permitidos';
            nodes.siteBadge.classList.add('allowed');
            return;
        }
        nodes.siteBadge.textContent = 'Por defecto';
    }

    async function loadSiteInfo() {
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tab) {
                nodes.siteDomain.textContent = 'Ninguna pestaña activa';
                nodes.siteBadge.textContent = '--';
                return;
            }
            currentTabId = tab.id || null;

            if (!tab.url || !/^https?:/i.test(tab.url)) {
                nodes.siteDomain.textContent = 'Página interna del navegador';
                nodes.siteBadge.textContent = '--';
                nodes.siteBadge.className = 'site-badge';
                return;
            }

            currentDomain = new URL(tab.url).hostname;
            nodes.siteDomain.textContent = currentDomain;

            const info = await send({ action: 'getCurrentSiteMode', domain: currentDomain });
            updateSiteUI((info && info.siteMode) || 'default', info);
            updatePlayerSiteUI(info);
            checkNetState();
        } catch (e) {
            nodes.siteDomain.textContent = 'No disponible';
        }
    }

    // ── ABN-074: aviso de sitio que dejó de responder ──────────────────────
    // `netwatch.js` escribe `data-net-silent` en <html> solo mientras hay silencio anómalo; aquí
    // solo se pregunta al content script y se pinta el aviso. Nunca se reconecta ni se toca el socket.
    async function checkNetState() {
        if (!currentTabId || !nodes.netWarning) return;
        try {
            const respuesta = await chrome.tabs.sendMessage(currentTabId, { action: 'getNetState' });
            const segundos = respuesta && Number(respuesta.netSilent) > 0 ? Number(respuesta.netSilent) : 0;
            if (segundos > 0) {
                nodes.netWarningText.textContent = `Este sitio lleva ${segundos} s sin recibir datos por su conexión. Puede que la partida esté desconectada: recarga.`;
                nodes.netWarning.hidden = false;
            } else {
                nodes.netWarning.hidden = true;
            }
        } catch (e) {
            // Pestaña interna o sin content script: no hay nada que avisar.
            nodes.netWarning.hidden = true;
        }
    }

    async function loadStats() {        try {
            const stats = await send({ action: 'getStats', tabId: currentTabId });
            nodes.adsBlocked.textContent = formatNumber(stats.adsBlocked);
            nodes.domainsBlocked.textContent = formatNumber(stats.domainsBlocked);
            nodes.sinceDate.textContent = stats.since ? new Date(stats.since).toLocaleDateString('es-ES') : 'Hoy';
            if (nodes.statsBreakdown) {
                nodes.statsBreakdown.textContent = `Red: ${formatNumber(stats.netBlocked)} · DOM: ${formatNumber(stats.domBlocked)}`;
            }
        } catch (e) { /* sin estadísticas disponibles */ }
    }

    // ── Listas (sin innerHTML con datos del usuario) ────────────────────────

    function renderList(container, items, listType) {
        container.textContent = '';
        if (!items.length) return;

        for (const domain of items) {
            const li = document.createElement('li');
            li.className = 'settings-list-item';

            const span = document.createElement('span');
            span.className = 'domain';
            span.textContent = domain;

            const button = document.createElement('button');
            button.className = 'remove-btn';
            button.type = 'button';
            button.textContent = '\u00d7';
            button.title = 'Quitar ' + domain;
            button.addEventListener('click', async () => {
                const action = listType === 'whitelist' ? 'removeFromWhitelist' : 'removeFromBlacklist';
                await send({ action, domain });
                await loadLists();
                await loadSiteInfo();
                await reloadTab();
            });

            li.appendChild(span);
            li.appendChild(button);
            container.appendChild(li);
        }
    }

    async function loadLists() {
        try {
            const response = await send({ action: 'getLists' });
            renderList(nodes.whitelistList, response.whitelist || [], 'whitelist');
            renderList(nodes.blacklistList, response.blacklist || [], 'blacklist');
        } catch (e) { /* listas no disponibles */ }
    }

    function domainFromInput(input) {
        return input.value
            .trim()
            .toLowerCase()
            .replace(/^[a-z]+:\/\//, '')
            .replace(/^www\./, '')
            .split('/')[0]
            .split(':')[0];
    }

    async function addToList(kind) {
        const input = kind === 'whitelist' ? nodes.whitelistInput : nodes.blacklistInput;
        const domain = domainFromInput(input);
        if (!domain) return;

        const action = kind === 'whitelist' ? 'addToWhitelist' : 'addToBlacklist';
        const response = await send({ action, domain });

        if (response && response.success) {
            input.value = '';
            await loadLists();
            await loadSiteInfo();
            await reloadTab();
        } else {
            input.value = '';
            input.placeholder = (response && response.error) || 'Dominio no válido';
            setTimeout(() => { input.placeholder = kind === 'whitelist' ? 'ej: gmail.com' : 'ej: sitio-con-muchos-ads.com'; }, 2500);
        }
    }

    // ── Eventos ─────────────────────────────────────────────────────────────

    nodes.toggle.addEventListener('change', async () => {
        const enabled = nodes.toggle.checked;
        setStatus(enabled, false);
        try {
            await send({ action: 'setEnabled', enabled });
            await reloadTab();
        } catch (e) {
            setStatus(!enabled, true);
        }
    });

    nodes.blocklistToggle.addEventListener('change', async () => {
        blocklistMode = nodes.blocklistToggle.checked;
        updateBlocklistDesc();
        try {
            await send({ action: 'setBlocklistMode', blocklistMode });
            await loadSiteInfo();
            await reloadTab();
        } catch (e) { /* estado revertido al recargar el popup */ }
    });

    nodes.consentToggle.addEventListener('change', async () => {
        const blockConsentBanners = nodes.consentToggle.checked;
        updateConsentDesc(blockConsentBanners);
        try {
            await send({ action: 'setConsentBlocking', blockConsentBanners });
            await reloadTab();
        } catch (e) { /* noop */ }
    });

    if (nodes.playerSiteToggle) {
    nodes.playerSiteToggle.addEventListener('change', async () => {
      if (!currentDomain) return;
      const habilitado = nodes.playerSiteToggle.checked;
      const response = await send({ action: 'setPlayerOffSite', domain: currentDomain, disabled: !habilitado });
      if (!response || !response.success) {
        nodes.playerSiteToggle.checked = !habilitado;
        showToast('No se pudo guardar el ajuste del sitio');
        return;
      }
      updatePlayerSiteUI({ playerOffForSite: !habilitado });
      showToast(habilitado ? 'Funciones de vídeo activadas · recargando' : 'Funciones de vídeo desactivadas · recargando');
      setTimeout(() => reloadTab(), 600);
    });
  }

  // ABN-056: se manda SOLO lo que ha cambiado. Antes se recomponían los tres campos desde la UI, con
  // `trimSeconds: 60` fijo, así que tocar la precarga desactivaba el recorte y perdía la ventana elegida.
  async function guardarBuffer(cambios) {
    const response = await send({ action: 'setBufferSettings', ...cambios });
    if (!response || !response.success) {
      showToast('No se pudo guardar el ajuste de buffer');
      return null;
    }
    updateTrimDesc(response.trimBackBuffer);
    updatePrefetchDesc(response.prefetchMinutes);
    return response;
  }

  nodes.trimToggle.addEventListener('change', async () => {
    const response = await guardarBuffer({ trimBackBuffer: nodes.trimToggle.checked });
    if (!response) nodes.trimToggle.checked = !nodes.trimToggle.checked;
    else showToast(response.trimBackBuffer ? 'Liberando buffer ya visto' : 'Liberar buffer desactivado');
  });

  nodes.prefetchToggle.addEventListener('change', async () => {
    const minutos = nodes.prefetchToggle.checked ? (Number(nodes.prefetchMinutes.value) || 10) : 0;
    const response = await guardarBuffer({ prefetchMinutes: minutos });
    if (!response) nodes.prefetchToggle.checked = !nodes.prefetchToggle.checked;
    else showToast(response.prefetchMinutes > 0 ? 'Precarga activada · recargando' : 'Precarga desactivada');
    if (response) setTimeout(() => chrome.tabs.reload(), 600);
  });

  nodes.prefetchMinutes.addEventListener('change', async () => {
    if (!nodes.prefetchToggle.checked) return;
    await guardarBuffer({ prefetchMinutes: Number(nodes.prefetchMinutes.value) || 10 });
    setTimeout(() => chrome.tabs.reload(), 600);
  });

  nodes.playerToggle.addEventListener('change', async () => {
    const playerRecovery = nodes.playerToggle.checked;
    const response = await send({ action: 'setPlayerRecovery', playerRecovery });
    if (!response || !response.success) {
      nodes.playerToggle.checked = !playerRecovery;
      showToast('No se pudo cambiar la recuperación del reproductor');
      return;
    }
    updatePlayerDesc(playerRecovery);
    showToast(playerRecovery ? 'Recuperación activada' : 'Recuperación desactivada');
  });

  nodes.strictToggle.addEventListener('change', async () => {
    const strictMode = nodes.strictToggle.checked;
    const response = await send({ action: 'setStrictMode', strictMode });
    if (!response || !response.success) {
      nodes.strictToggle.checked = !strictMode;
      showToast('No se pudo cambiar el modo estricto');
      return;
    }
    updateStrictDesc(strictMode);
    showToast(strictMode ? 'Modo estricto activado · recargando' : 'Modo estricto desactivado · recargando');
    setTimeout(() => chrome.tabs.reload(), 600);
  });

  nodes.stealthToggle.addEventListener('change', async () => {
        const stealthMode = nodes.stealthToggle.checked;
        updateStealthDesc(stealthMode);
        try {
            await send({ action: 'setStealthMode', stealthMode });
            await reloadTab();
        } catch (e) { /* noop */ }
    });

    modePills.forEach((btn) => {
        btn.addEventListener('click', async () => {
            currentMode = btn.dataset.mode;
            updateModeUI(currentMode);
            try {
                await send({ action: 'setMode', mode: currentMode });
                await reloadTab();
            } catch (e) { /* noop */ }
        });
    });

    siteBtns.forEach((btn) => {
        btn.addEventListener('click', async () => {
            const siteMode = btn.dataset.action;
            updateSiteUI(siteMode, null);
            try {
                const response = await send({ action: 'setSiteMode', domain: currentDomain, siteMode });
                if (response && response.success === false) {
                    nodes.siteDomain.textContent = response.error || 'No se pudo aplicar';
                    return;
                }
                await reloadTab();
            } catch (e) { /* noop */ }
        });
    });

    nodes.btnReset.addEventListener('click', async () => {
        try {
            await send({ action: 'resetStats' });
            await loadStats();
            nodes.btnReset.textContent = 'Estadísticas reseteadas';
            setTimeout(() => {
                nodes.btnReset.textContent = 'Resetear estadísticas';
            }, 1500);
        } catch (e) { /* noop */ }
    });

    function openSettings() {
        nodes.settingsOverlay.classList.add('active');
        loadLists();
    }

    function closeSettings() {
        nodes.settingsOverlay.classList.remove('active');
    }

    nodes.settingsBtn.addEventListener('click', openSettings);
    if (nodes.netReload) nodes.netReload.addEventListener('click', () => reloadTab());

    // ABN-075: el interruptor guarda de verdad el estado (antes solo se pintaba) y el botón copia el
    // registro de la pestaña activa.
    if (nodes.debugToggle) {
        nodes.debugToggle.addEventListener('change', async () => {
            try {
                const respuesta = await send({ action: 'setDebugLog', debugLog: nodes.debugToggle.checked });
                if (respuesta && respuesta.success) nodes.debugToggle.checked = respuesta.debugLog === true;
            } catch (e) {
                nodes.debugToggle.checked = !nodes.debugToggle.checked;
            }
        });
    }

    if (nodes.debugCopy) {
        nodes.debugCopy.addEventListener('click', async () => {
            const texto = await recogerLog();
            if (nodes.debugOut) {
                nodes.debugOut.hidden = false;
                nodes.debugOut.textContent = texto || 'Sin líneas todavía: enciende el registro y recarga la página.';
            }
            try {
                await navigator.clipboard.writeText(texto);
                nodes.debugCopy.textContent = 'Copiado ✓';
            } catch (e) {
                nodes.debugCopy.textContent = 'No se pudo copiar';
            }
            setTimeout(() => { nodes.debugCopy.textContent = 'Copiar registro de esta pestaña'; }, 2000);
        });
    }
    nodes.settingsClose.addEventListener('click', closeSettings);
    nodes.settingsOverlay.addEventListener('click', (event) => {
        if (event.target === nodes.settingsOverlay) closeSettings();
    });

    nodes.whitelistAdd.addEventListener('click', () => addToList('whitelist'));
    nodes.blacklistAdd.addEventListener('click', () => addToList('blacklist'));
    nodes.whitelistInput.addEventListener('keypress', (event) => {
        if (event.key === 'Enter') addToList('whitelist');
    });
    nodes.blacklistInput.addEventListener('keypress', (event) => {
        if (event.key === 'Enter') addToList('blacklist');
    });

    // ── Arranque ────────────────────────────────────────────────────────────

    applyVersion();
    await loadSiteInfo();

    try {
        await loadState();
    } catch (e) {
        setStatus(false, true);
    }

    await loadStats();
    statsTimer = setInterval(loadStats, 1500);
    window.addEventListener('unload', () => {
        if (statsTimer) clearInterval(statsTimer);
    });
});
