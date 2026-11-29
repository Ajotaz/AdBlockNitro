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
        for (const rec of sockets) {
            if (!rec.abierto) continue;
            const silencio = ahora - rec.ultimo;
            if (silencio > umbral(rec)) peor = Math.max(peor, silencio);
        }
        const doc = document.documentElement;
        if (!doc) return;
        if (peor > 0) {
            const segundos = String(Math.round(peor / 1000));
            if (doc.getAttribute(ATTR) !== segundos) doc.setAttribute(ATTR, segundos);
        } else if (doc.hasAttribute(ATTR)) {
            doc.removeAttribute(ATTR);
        }
    }

    function Wrapped(url, protocolos) {
        const ws = protocolos === undefined ? new Native(url) : new Native(url, protocolos);
        const rec = { abierto: false, ultimo: Date.now(), anterior: 0, mensajes: 0, huecos: [] };
        sockets.push(rec);

        ws.addEventListener('open', () => {
            rec.abierto = true;
            rec.ultimo = Date.now();
            rec.anterior = 0;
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
        });
        ws.addEventListener('close', () => {
            rec.abierto = false;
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
