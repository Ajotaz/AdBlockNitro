'use strict';
/**
 * netwatch.js — mundo MAIN (ABN-074).
 *
 * Detecta un WebSocket que se queda **callado sin cerrarse**: el caso que se midió en ABN-069 (Chrome
 * suspende el socket con un corte de red y el cliente no se entera; el servidor puede tardar en
 * cerrarlo). No reconecta ni toca tramas — eso no es posible y no se promete (ADR-018). Solo avisa.
 *
 * Cómo lo dice: escribe `data-net-silent="<segundos>"` en `<html>` **solo mientras hay silencio
 * anómalo**, y lo quita al primer mensaje. `content.js` lo lee cuando el popup pregunta.
 * Es un residuo de detección asumido y acotado: el atributo no existe en una página sana (L-38:
 * la defensa es no escribir; aquí solo se escribe cuando la página ya está rota).
 *
 * El envoltorio es invisible: prototipo nativo, constantes y `toString()` copiados, sin globales.
 */
(() => {
    const Native = window.WebSocket;
    if (typeof Native !== 'function') return;

    const ATTR = 'data-net-silent';
    const SUELO_MS = 3000;   // por debajo de 3 s no se avisa: sería ruido en cualquier juego
    const TECHO_MS = 30000;
    const FACTOR = 2.5;      // silencio anómalo = 2,5 × la cadencia medida del propio socket
    const MIN_MENSAJES = 5;  // sin cadencia fiable no se juzga

    const sockets = [];
    let vigilante = null;

    // ── Registro de diagnóstico (ABN-075) ───────────────────────────────────────
    // Mismo canal que `player.js`: solo con el interruptor del popup encendido.
    const LOG_ATTR = 'data-media-log';
    let logActivo = false;
    const logBuffer = [];
    let logSucio = false;

    function logEncendido() {
        try { return document.documentElement.getAttribute(LOG_ATTR) === '1'; } catch (e) { return false; }
    }

    function volcarLog() {
        if (logSucio) return;
        logSucio = true;
        setTimeout(() => {
            logSucio = false;
            try {
                let sink = document.querySelector('script[data-abn-log="net"]');
                if (!sink) {
                    sink = document.createElement('script');
                    sink.type = 'application/json';
                    sink.setAttribute('data-abn-log', 'net');
                    (document.head || document.documentElement).appendChild(sink);
                }
                sink.textContent = JSON.stringify(logBuffer);
            } catch (e) { /* todavía sin <head> */ }
        }, 400);
    }

    function registro(mensaje, datos) {
        if (!logActivo) return;
        const entrada = { at: Date.now(), m: mensaje };
        if (datos !== undefined) entrada.d = datos;
        logBuffer.push(entrada);
        if (logBuffer.length > 150) logBuffer.shift();
        volcarLog();
        try { console.log('[abn:net]', mensaje, datos === undefined ? '' : datos); } catch (e) { /* noop */ }
    }

    logActivo = logEncendido();
    try {
        new MutationObserver(() => { logActivo = logEncendido(); })
            .observe(document.documentElement, { attributes: true, attributeFilter: [LOG_ATTR] });
    } catch (e) { /* sin conmutación en caliente */ }

    function mediana(numeros) {
        if (!numeros.length) return 0;
        const orden = numeros.slice().sort((a, b) => a - b);
        const mitad = Math.floor(orden.length / 2);
        return orden.length % 2 ? orden[mitad] : (orden[mitad - 1] + orden[mitad]) / 2;
    }

    function umbral(rec) {
        if (rec.mensajes < MIN_MENSAJES || !rec.huecos.length) return Infinity;
        return Math.min(TECHO_MS, Math.max(SUELO_MS, mediana(rec.huecos) * FACTOR));
    }

    function revisar() {
        const ahora = Date.now();
        let peor = 0;
        let quien = null;
        for (const rec of sockets) {
            if (!rec.abierto) continue;
            const silencio = ahora - rec.ultimo;
            if (silencio > umbral(rec) && silencio > peor) {
                peor = silencio;
                quien = rec;
            }
        }
        const doc = document.documentElement;
        if (!doc) return;
        if (peor > 0) {
            const segundos = String(Math.round(peor / 1000));
            if (doc.getAttribute(ATTR) !== segundos) doc.setAttribute(ATTR, segundos);
            // Un aviso por episodio de silencio, no uno por segundo.
            if (!quien.avisado) {
                quien.avisado = true;
                registro('silencio:inicio', {
                    ms: peor, umbralMs: Math.round(umbral(quien)), cadenciaMs: Math.round(mediana(quien.huecos)),
                    mensajes: quien.mensajes, url: String(quien.url || '').slice(0, 80),
                });
            }
        } else {
            if (doc.hasAttribute(ATTR)) doc.removeAttribute(ATTR);
            for (const rec of sockets) {
                if (rec.avisado) {
                    registro('silencio:fin', { ms: ahora - rec.ultimo, mensajes: rec.mensajes });
                    rec.avisado = false;
                }
            }
        }
    }

    function Wrapped(url, protocolos) {
        const ws = protocolos === undefined ? new Native(url) : new Native(url, protocolos);
        const rec = { url: String(url), abierto: false, ultimo: Date.now(), anterior: 0, mensajes: 0, huecos: [] };
        sockets.push(rec);

        ws.addEventListener('open', () => {
            rec.abierto = true;
            rec.ultimo = Date.now();
            rec.anterior = 0;
            registro('socket:abierto', { url: String(rec.url || '').slice(0, 80) });
            if (!vigilante) vigilante = setInterval(revisar, 1000);
        });
        ws.addEventListener('message', () => {
            const ahora = Date.now();
            if (rec.anterior) {
                rec.huecos.push(ahora - rec.anterior);
                if (rec.huecos.length > 200) rec.huecos.shift();
            }
            rec.anterior = ahora;
            rec.ultimo = ahora;
            rec.mensajes++;
            if (rec.mensajes === MIN_MENSAJES) {
                registro('socket:cadencia', {
                    medianaMs: Math.round(mediana(rec.huecos)), umbralMs: Math.round(umbral(rec)),
                    url: String(rec.url || '').slice(0, 80),
                });
            }
        });
        ws.addEventListener('close', (evento) => {
            rec.abierto = false;
            registro('socket:cerrado', { code: evento.code, reason: String(evento.reason || '').slice(0, 60), mensajes: rec.mensajes });
            revisar();
        });
        return ws;
    }

    Wrapped.prototype = Native.prototype;
    for (const clave of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) Wrapped[clave] = Native[clave];
    Object.defineProperty(Wrapped, 'name', { value: 'WebSocket', configurable: true });
    Object.defineProperty(Wrapped, 'toString', {
        value: function toString() { return Native.toString(); },
        configurable: true,
        enumerable: false,
    });

    window.WebSocket = Wrapped;
})();
