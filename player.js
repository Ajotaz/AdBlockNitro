/**
 * ╔═══════════════════════════════════════════════════════════════╗
 * ║  Nitrosen v1.3.0 — reproductor resiliente (mundo MAIN)         ║
 * ║  Copyright (c) 2026 Ajotaz — https://ajotaz.com               ║
 * ║  Licensed under the Nitrosen License Agreement.               ║
 * ╚═══════════════════════════════════════════════════════════════╝
 *
 * ABN-047. Qué problema resuelve, medido en docs/VERIFICATION.md §8:
 * si el buffer se agota con la red caída, JW Player 8 pasa a `error` y NO vuelve cuando la red
 * regresa. Ni `play()` ni `seek()` lo rescatan; `load(getPlaylistItem())` sí.
 *
 * Lo que hace, en dos capas:
 *   1) PREVENCIÓN — en `offline` pausa; en `online` reanuda donde estaba. Así no se llega al `error`.
 *   2) RECUPERACIÓN — si hay `error` o lleva demasiado tiempo en `buffering` sin avanzar, recarga el
 *      item y vuelve a la posición guardada.
 *
 * Lo que NO hace, a propósito: no cambia el bitrate ni el ABR (el reproductor de cuevana sirve una
 * sola rendition de 1,34 Mbps, no hay nada que limitar), no fuerza más buffer del que decide el sitio
 * y no puede arreglar la velocidad del CDN. No promete «sin parones»: acorta el tiempo muerto.
 *
 * El interruptor vive en el popup y llega aquí como atributo en <html>, el mismo canal que usa
 * `injected.js` con `data-abn-off` (L-26): el mundo MAIN no tiene acceso a `chrome.storage`.
 *
 * ABN-057: los atributos solo existen cuando el valor se aparta del de defecto, así que con los
 * ajustes de fábrica no hay ninguno que leer (ni ninguno que un sitio pueda detectar).
 */
(function () {
    'use strict';

    var ATR = 'data-media-state';        // interruptor general (ausente = activo)
    var ATR_TRIM = 'data-media-trim';    // ABN-049: 30 | 60 | 120 (segundos que se conservan)
    var ATR_PREFETCH = 'data-media-prefetch'; // ABN-048: 5 | 10 | 20 (minutos por delante)
    var POS_KEY = '_mts';                // ABN-057: sin las iniciales del proyecto
    var MAX_INTENTOS = 3;          // por PÁGINA y ventana de tiempo (ABN-076: antes era por instancia)
    var VENTANA_INTENTOS = 300000; // 5 minutos
    var BUFFER_AGOTADO_MS = 15000; // buffering sin avanzar ⇒ intentar recuperar
    var ESPERA_ITEM_MS = 9000;     // margen para que `load()` deje el medio listo

    // ── Registro de diagnóstico (ABN-075) ───────────────────────────────────────
    // Solo con el interruptor del popup encendido. Escribe en la consola de la página y en un
    // `<script type="application/json" data-abn-log="player">` para que el popup pueda copiarlo.
    // Con el interruptor apagado no hay ni atributo ni escritura: no hay nada que detectar.
    var LOG_ATTR = 'data-media-log';
    var logActivo = false;
    var logBuffer = [];
    var logSucio = false;

    function logEncendido() {
        try { return document.documentElement.getAttribute(LOG_ATTR) === '1'; } catch (e) { return false; }
    }

    function volcarLog() {
        if (logSucio) return;
        logSucio = true;
        setTimeout(function () {
            logSucio = false;
            try {
                var sink = document.querySelector('script[data-abn-log="player"]');
                if (!sink) {
                    sink = document.createElement('script');
                    sink.type = 'application/json';
                    sink.setAttribute('data-abn-log', 'player');
                    (document.head || document.documentElement).appendChild(sink);
                }
                sink.textContent = JSON.stringify(logBuffer);
            } catch (e) { /* nodo aún no disponible */ }
        }, 400);
    }

    function registro(mensaje, datos) {
        if (!logActivo) return;
        var entrada = { at: Date.now(), m: mensaje };
        if (datos !== undefined) entrada.d = datos;
        logBuffer.push(entrada);
        if (logBuffer.length > 150) logBuffer.shift();
        volcarLog();
        try { console.log('[abn:player]', mensaje, datos === undefined ? '' : datos); } catch (e) { /* noop */ }
    }

    /** Instantánea barata del `<video>` para saber en qué estado estaba cuando falló. */
    function estadoVideo(video) {
        try {
            var b = video.buffered;
            var delante = 0;
            for (var i = 0; i < b.length; i++) {
                if (video.currentTime >= b.start(i) && video.currentTime <= b.end(i)) delante = b.end(i) - video.currentTime;
            }
            return {
                t: Math.round((video.currentTime || 0) * 10) / 10,
                rs: video.readyState,
                ns: video.networkState,
                pausa: !!video.paused,
                colchon: Math.round(delante * 10) / 10,
                err: video.error ? video.error.code : 0,
            };
        } catch (e) {
            return { error: e.message };
        }
    }

    // ABN-076: el cupo de recuperaciones es de la PÁGINA, no de cada reproductor. Un sitio que recrea
    // el player (o el vídeo) reiniciaba el cupo y la recuperación recargaba el medio en bucle.
    var intentosPagina = [];

    function quedaCupo() {
        var t = Date.now();
        intentosPagina = intentosPagina.filter(function (marca) { return t - marca < VENTANA_INTENTOS; });
        return intentosPagina.length < MAX_INTENTOS;
    }

    logActivo = logEncendido();
    try {
        new MutationObserver(function () { logActivo = logEncendido(); })
            .observe(document.documentElement, { attributes: true, attributeFilter: [LOG_ATTR] });
    } catch (e) { /* sin MutationObserver no hay conmutación en caliente */ }

    /** El interruptor está activo salvo que el popup lo apague expresamente. */
    function activo() {
        var root = document.documentElement;
        if (!root) return true;
        return root.getAttribute(ATR) !== 'off';
    }

    var reproductores = [];

    // ── ABN-078 · Cortar el popunder ANTES de que abra la pestaña ───────────────
    // Mientras hay un vídeo reproduciéndose, `window.open` hacia otro sitio devuelve `null`: no se
    // crea la pestaña, que es lo que se lleva el foco y deja el vídeo en pausa. Con las funciones de
    // vídeo apagadas para el sitio, o sin vídeo en marcha, se deja pasar el `open` nativo.
    var openNativo = window.open;

    function sitioDe(url) {
        try {
            return new URL(url, location.href).hostname.toLowerCase();
        } catch (error) {
            return '';
        }
    }

    function mismoSitio(a, b) {
        function base(host) {
            return String(host || '').toLowerCase().split('.').slice(-2).join('.');
        }
        return !!a && !!b && base(a) === base(b);
    }

    // ABN-078: el anuncio de cuevana salta en el MISMO clic de play, cuando el vídeo todavía no
    // está reproduciendo. Se recuerda el último clic dentro del reproductor y se usa como disparador.
    var ultimoClicVideo = 0;

    function clicEnVideo(evento) {
        var objetivo = evento.target;
        if (!objetivo) return;
        if (objetivo.tagName === 'VIDEO') { ultimoClicVideo = Date.now(); return; }
        var video = document.querySelector('video');
        if (!video) return;
        var caja = video.getBoundingClientRect();
        if (!caja.width || !caja.height) return;
        var x = evento.clientX;
        var y = evento.clientY;
        if (x >= caja.left && x <= caja.right && y >= caja.top && y <= caja.bottom) ultimoClicVideo = Date.now();
    }

    try {
        document.addEventListener('pointerdown', clicEnVideo, true);
        document.addEventListener('click', clicEnVideo, true);
    } catch (error) { /* sin captura no hay clic recordado */ }

    function hayVideoEnMarcha() {
        var videos = document.querySelectorAll('video');
        for (var i = 0; i < videos.length; i++) {
            if (!videos[i].paused && videos[i].currentTime > 0 && videos[i].readyState >= 2) return true;
        }
        return false;
    }

    try {
        var openEnvuelto = function (url) {
            var destino = url === undefined || url === null ? '' : String(url);
            var clicReciente = ultimoClicVideo > 0 && (ahora() - ultimoClicVideo) < 2500;
            if (activo() && (hayVideoEnMarcha() || clicReciente) && !mismoSitio(sitioDe(destino), location.hostname)) {
                registro('popup:bloqueado', { url: destino.slice(0, 120) });
                return null;
            }
            return openNativo.apply(window, arguments);
        };
        Object.defineProperty(openEnvuelto, 'name', { value: 'open', configurable: true });
        Object.defineProperty(openEnvuelto, 'toString', {
            value: function toString() { return openNativo.toString(); },
            configurable: true,
            enumerable: false,
        });
        window.open = openEnvuelto;
    } catch (error) {
        /* si el sitio define `open` de forma no configurable, se queda el nativo */
    }

    // Posición guardada por URL: sobrevive a una recarga sin tocar nada del sitio.
    function guardarPosicion(url, posicion) {
        try {
            if (!url || !isFinite(posicion)) return;
            var mapa = JSON.parse(sessionStorage.getItem(POS_KEY) || '{}');
            mapa[url] = Math.floor(posicion);
            var claves = Object.keys(mapa);
            if (claves.length > 25) delete mapa[claves[0]];
            sessionStorage.setItem(POS_KEY, JSON.stringify(mapa));
        } catch (error) {
            /* sessionStorage lleno o bloqueado: no es crítico */
        }
    }

    function leerPosicion(url) {
        try {
            var mapa = JSON.parse(sessionStorage.getItem(POS_KEY) || '{}');
            return typeof mapa[url] === 'number' ? mapa[url] : null;
        } catch (error) {
            return null;
        }
    }

    function ahora() {
        return Date.now();
    }

    /** Vigila un reproductor de JW. */
    function vigilar(player) {
        if (!player || !player.on || reproductores.some(function (p) { return p.player === player; })) return;

        var estado = {
            player: player,
            posicion: null,
            reanudar: false,
            intentos: [],
            bufferingDesde: 0,
            ultimaPosicion: -1,
        };
        reproductores.push(estado);

        try {
            player.on('time', function (evento) {
                if (!evento || typeof evento.position !== 'number') return;
                estado.posicion = evento.position;
                if (Math.floor(evento.position) % 5 === 0) guardarPosicion(location.href, evento.position);
            });

            player.on('play', function () {
                estado.reanudar = false;
                estado.bufferingDesde = 0;
            });

            player.on('error', function () {
                // El sitio tampoco lo arregla: probamos nosotros. Si no hay red, queda pendiente.
                estado.pendiente = true;
                setTimeout(function () { recuperar(estado, 'error del reproductor'); }, 1500);
            });
        } catch (error) {
            /* una versión de JW sin eventos: se queda con el watchdog */
        }

        // Watchdog: `buffering` eterno no emite `error`, hay que mirarlo.
        setInterval(function () {
            if (!activo()) return;
            var estadoActual;
            try {
                estadoActual = player.getState ? player.getState() : null;
            } catch (error) {
                return;
            }
            if (estadoActual === 'error') {
                estado.bufferingDesde = 0;
                recuperar(estado, 'estado de error');
                return;
            }
            if (estadoActual !== 'buffering') {
                estado.bufferingDesde = 0;
                return;
            }
            var posicion = -1;
            try {
                posicion = player.getPosition ? player.getPosition() : -1;
            } catch (error) {
                posicion = -1;
            }
            if (posicion !== estado.ultimaPosicion) {
                estado.ultimaPosicion = posicion;
                estado.bufferingDesde = ahora();
                return;
            }
            if (!estado.bufferingDesde) estado.bufferingDesde = ahora();
            if (ahora() - estado.bufferingDesde < BUFFER_AGOTADO_MS) return;
            estado.bufferingDesde = 0;
            recuperar(estado, 'buffer agotado');
        }, 2000);
    }

    /** Recarga el item y vuelve a la posición. Es lo único que revivió al reproductor en la prueba. */
    function recuperar(estado, motivo) {
        if (!activo()) return;
        if (!navigator.onLine) {
            // Sin red no se puede recuperar AHORA, pero el error ya ocurrió: hay que recordarlo o se
            // pierde para siempre (el reproductor no vuelve solo).
            estado.pendiente = true;
            return;
        }
        if (navigator.connection && navigator.connection.saveData) return;

        var t = ahora();
        estado.intentos = estado.intentos.filter(function (marca) { return t - marca < VENTANA_INTENTOS; });
        if (estado.intentos.length >= MAX_INTENTOS || !quedaCupo()) {
            registro('jw:recuperar:limite', { motivo: motivo, intentos: estado.intentos.length, pagina: intentosPagina.length });
            return;
        }
        estado.intentos.push(t);
        intentosPagina.push(t);

        var player = estado.player;

        // La posición se pregunta AL REPRODUCTOR, no solo al último evento `time`: si el usuario
        // salta a otro punto y la red cae antes de que llegue el evento, el caché está obsoleto y
        // reanudaríamos en el sitio equivocado (visto en la prueba: volvía al minuto 0).
        var posicion = 0;
        try {
            if (player.getPosition) posicion = player.getPosition() || 0;
        } catch (error) {
            posicion = 0;
        }
        if (!(posicion > 0)) posicion = estado.posicion || leerPosicion(location.href) || 0;
        var item = null;
        try {
            item = player.getPlaylistItem ? player.getPlaylistItem() : null;
        } catch (error) {
            item = null;
        }
        if (!item || !player.load) return;

        registro('jw:recuperar:inicio', { motivo: motivo, posicion: Math.round(posicion), intentos: estado.intentos.length });
        try {
            player.load(item);
        } catch (error) {
            registro('jw:recuperar:load-error', { error: error.message });
            return;
        }

        // `load()` tarda en dejar el medio listo: hay que esperar antes de buscar y reproducir.
        var inicio = ahora();
        var espera = setInterval(function () {
            var listo = false;
            try {
                var v = document.querySelector('video');
                listo = !!v && v.readyState >= 2;
            } catch (error) {
                listo = false;
            }
            if (!listo && ahora() - inicio < ESPERA_ITEM_MS) return;
            clearInterval(espera);
            registro('jw:recuperar:listo', { listo: listo, esperaMs: ahora() - inicio, posicion: Math.round(posicion) });
            try {
                if (posicion > 0) player.seek(posicion);
                player.play();
            } catch (error) {
                registro('jw:recuperar:play-error', { error: error.message });
            }
        }, 500);
    }

    // ── Capa genérica: reproductores que no son JW ───────────────────────────────

    /**
     * ABN-053 · ¿El medio está protegido con DRM (Widevine/PlayReady/FairPlay)?
     *
     * Cuando el `<video>` tiene `mediaKeys`, recargar el medio con `load()` destruye el `MediaSource` y
     * con él la sesión de licencias: el reproductor se queda pidiendo licencia y no vuelve. Es decir,
     * «recuperar» crearía un fallo peor. Ante la duda se asume protegido y no se toca.
     */
    function tieneDRM(video) {
        try {
            return !!(video && video.mediaKeys);
        } catch (error) {
            return true;
        }
    }

    function vigilarVideo(video) {
        if (!video || video.__abnVigilado) return;
        Object.defineProperty(video, '__abnVigilado', { value: true, enumerable: false });

        var ultimaRecuperacion = 0;
        function rescatar() {
            if (!logActivo) {
                /* sin registro no se paga ni una comprobación extra */
            }
            registro('vid:rescatar', Object.assign({ motivo: 'evento' }, estadoVideo(video)));
            if (!activo() || !navigator.onLine) return;
            // ABN-053: con DRM no se recarga el medio; solo se pausa y se reanuda.
            if (tieneDRM(video)) {
                registro('vid:rescatar:omitido', { motivo: 'drm' });
                return;
            }
            if (ahora() - ultimaRecuperacion < VENTANA_INTENTOS) {
                registro('vid:rescatar:omitido', { motivo: 'espera', faltanMs: VENTANA_INTENTOS - (ahora() - ultimaRecuperacion) });
                return;
            }
            if (!quedaCupo()) {
                registro('vid:rescatar:omitido', { motivo: 'cupo de pagina', pagina: intentosPagina.length });
                return;
            }
            ultimaRecuperacion = ahora();
            intentosPagina.push(ahora());
            registro('vid:rescatar:load', estadoVideo(video));
            try {
                var posicion = video.currentTime;
                video.load();
                video.currentTime = posicion;
                var promesa = video.play();
                if (promesa && promesa.catch) promesa.catch(function () {});
            } catch (error) {
                registro('vid:rescatar:error', { error: error.message });
            }
        }

        video.addEventListener('error', rescatar);
        video.addEventListener('stalled', function () {
            var antes = estadoVideo(video);
            setTimeout(function () {
                if (video.readyState < 2 && !video.paused) {
                    registro('vid:stalled:15s', Object.assign({ antes: antes }, estadoVideo(video)));
                    rescatar();
                } else {
                    registro('vid:stalled:recuperado', Object.assign({ antes: antes }, estadoVideo(video)));
                }
            }, BUFFER_AGOTADO_MS);
        });

        // Traza de por qué se para: quién pausa, cuándo se queda sin datos y cuándo vuelve.
        ['waiting', 'pause', 'play', 'emptied', 'ended'].forEach(function (evento) {
            video.addEventListener(evento, function () {
                registro('vid:' + evento, estadoVideo(video));
            });
        });
        registro('vid:vigilado', Object.assign({ src: String(video.currentSrc || video.src || '').slice(0, 80) }, estadoVideo(video)));
    }

    function escanearVideos() {
        var videos = document.querySelectorAll('video');
        for (var i = 0; i < videos.length; i++) {
            // Los que gestiona JW ya los cubre `recuperar()`; no duplicar.
            if (videos[i].closest && videos[i].closest('.jw-wrapper')) continue;
            vigilarVideo(videos[i]);
        }
    }

    // ── Prevención: pausar al perder la red, reanudar al volver ──────────────────

    var videosPausados = [];

    window.addEventListener('offline', function () {
        cancelarPrecarga();
        if (!activo()) return;

        // Cualquier reproductor, también los de DRM: pausar no rompe licencias y conserva el colchón.
        var todos = document.querySelectorAll('video');
        for (var i = 0; i < todos.length; i++) {
            var video = todos[i];
            try {
                if (!video.paused && !video.ended && video.readyState >= 2) {
                    video.pause();
                    if (videosPausados.indexOf(video) === -1) videosPausados.push(video);
                }
            } catch (error) { /* nada */ }
        }
        reproductores.forEach(function (estado) {
            try {
                if (estado.player.getState && estado.player.getState() === 'playing') {
                    estado.reanudar = true;
                    estado.player.pause();
                }
            } catch (error) {
                /* reproductor sin API */
            }
        });
    });

    window.addEventListener('online', function () {
        if (!activo()) return;

        // Reanudar lo que pausamos. Con DRM es lo único que se hace.
        var pendientes = videosPausados.slice();
        videosPausados = [];
        pendientes.forEach(function (video) {
            try {
                if (video && !video.ended) {
                    var promesa = video.play();
                    if (promesa && promesa.catch) promesa.catch(function () {});
                }
            } catch (error) { /* nada */ }
        });
        reproductores.forEach(function (estado) {
            var estabaEnError = false;
            try {
                estabaEnError = !!(estado.player.getState && estado.player.getState() === 'error');
            } catch (error) {
                estabaEnError = false;
            }
            var hayQueRecuperar = estado.pendiente || estabaEnError;
            var hayQueReanudar = estado.reanudar;
            estado.pendiente = false;
            estado.reanudar = false;
            if (hayQueRecuperar) {
                recuperar(estado, 'red restaurada');
                return;
            }
            if (!hayQueReanudar) return;
            try {
                estado.player.play();
            } catch (error) {
                /* nada que hacer */
            }
        });
    });

    // ── Enganchar la fábrica de JW sin delatarse ─────────────────────────────────

    function envolverFabrica(fabrica) {
        if (typeof fabrica !== 'function' || fabrica.__abnEnvuelta) return fabrica;

        function envuelta() {
            var player = fabrica.apply(this, arguments);
            try {
                vigilar(player);
            } catch (error) {
                /* la envoltura nunca debe romper al sitio */
            }
            return player;
        }
        // Se copian las propiedades estáticas (version, api…) para no cambiar el contrato.
        try {
            Object.getOwnPropertyNames(fabrica).forEach(function (clave) {
                if (clave === 'length' || clave === 'name' || clave === 'prototype' || clave === 'caller' || clave === 'arguments') return;
                Object.defineProperty(envuelta, clave, Object.getOwnPropertyDescriptor(fabrica, clave));
            });
        } catch (error) {
            /* si no se puede copiar, la firma sigue siendo llamable */
        }
        Object.defineProperty(envuelta, '__abnEnvuelta', { value: true, enumerable: false });
        envuelta.toString = function () {
            return fabrica.toString();
        };
        return envuelta;
    }

    var fabricaActual = window.jwplayer;
    try {
        Object.defineProperty(window, 'jwplayer', {
            configurable: true,
            enumerable: false,
            get: function () {
                return fabricaActual;
            },
            set: function (valor) {
                fabricaActual = envolverFabrica(valor);
            },
        });
    } catch (error) {
        /* si ya está definida de forma no configurable, se intenta vigilar lo existente */
        if (fabricaActual) vigilar(fabricaActual());
    }


    // ═══════════════════════════════════════════════════════════════════════════
    // ABN-049 · Liberar el buffer ya visto
    //
    // Medido (docs/VERIFICATION.md §11): `SourceBuffer.remove(0, currentTime - margen)` funciona y no
    // interrumpe la reproducción. NO amplía el buffer por delante: JW no bufferea más por tener RAM
    // libre. Sirve para memoria, que en sesiones largas es mucha (una película completa ≈ 900 MB).
    // ═══════════════════════════════════════════════════════════════════════════

    var sourceBuffers = [];

    function segundosRecorte() {
        var root = document.documentElement;
        var valor = root ? parseInt(root.getAttribute(ATR_TRIM) || '0', 10) : 0;
        if (!valor || valor < 10) return 0;
        return Math.min(valor, 600);
    }

    function recortarBufferVisto() {
        var margen = segundosRecorte();
        if (!margen) return;

        var video = document.querySelector('video');
        if (!video || !isFinite(video.currentTime)) return;
        var posicion = video.currentTime;
        if (posicion <= margen + 15) return;   // aún hay poco que liberar

        var fin = posicion - margen;
        for (var i = 0; i < sourceBuffers.length; i++) {
            var buffer = sourceBuffers[i];
            // `remove()` con el buffer ocupado lanza InvalidStateError y hay que reintentar luego.
            if (!buffer || buffer.updating) continue;
            try {
                if (!buffer.buffered || !buffer.buffered.length) continue;
                // Solo si hay contenido claramente por debajo del punto de corte.
                if (buffer.buffered.start(0) >= fin - 5) continue;
                buffer.remove(0, fin);
            } catch (error) {
                /* se reintenta en la siguiente pasada */
            }
        }
    }

    function engancharMediaSource() {
        try {
            var prototipo = window.MediaSource && window.MediaSource.prototype;
            if (!prototipo || !prototipo.addSourceBuffer) return false;
            var original = prototipo.addSourceBuffer;
            function envuelto() {
                var buffer = original.apply(this, arguments);
                try { sourceBuffers.push(buffer); } catch (error) { /* nada */ }
                return buffer;
            }
            Object.defineProperty(envuelto, '__abnEnvuelta', { value: true, enumerable: false });
            envuelto.toString = function () { return original.toString(); };
            Object.defineProperty(prototipo, 'addSourceBuffer', {
                configurable: true,
                enumerable: false,
                writable: true,
                value: envuelto,
            });
            return true;
        } catch (error) {
            return false;
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // ABN-048 · Precarga de segmentos a la caché HTTP
    //
    // Los segmentos responden con `max-age=31536000` y la playlist trae
    // `#EXT-X-ALLOW-CACHE:YES` (VERIFICATION §10), así que las peticiones que hagamos por delante
    // las sirve luego la caché y el reproductor no necesita red.
    //
    // No es «la película entera»: son ~926 MB. Aquí se precargan N minutos, con frenos:
    //   · solo con conexión buena medida y sin ahorro de datos;
    //   · se detiene mientras el reproductor está buffereando (no competir con él);
    //   · tope duro de bytes y cancelación al navegar.
    // ═══════════════════════════════════════════════════════════════════════════

    var playlists = [];

    // ABN-050 · lo que pide el reproductor, para no descargar dos veces el mismo segmento.
    //   pedidos   → última vez que el reproductor pidió cada URL
    //   enVuelo   → URLs que se están descargando ahora mismo
    //   precargados → URLs que ya bajamos nosotros
    var pedidos = new Map();
    var enVuelo = new Set();
    var precargados = new Set();
    var esNuestraPeticion = false;

    var precarga = { activa: false, cancelada: false, descargados: 0, bytes: 0, saltados: 0 };
    var MAX_BYTES_PRECARGA = 220 * 1024 * 1024;   // tope duro por sesión
    var PAUSA_ENTRE_SEGMENTOS_MS = 250;

    function minutosPrecarga() {
        var root = document.documentElement;
        var valor = root ? parseInt(root.getAttribute(ATR_PREFETCH) || '0', 10) : 0;
        if (!valor || valor < 1) return 0;
        return Math.min(valor, 30);
    }

    /**
     * Filtro de conexión. `downlink` es una estimación poco fiable (aquí reporta 1,5 Mbps con el vídeo
     * de 1,34 Mbps reproduciéndose sin cortes), así que no se usa como umbral principal: solo se
     * descartan los casos claramente hostiles. La seguridad real la da el colchón (`puedeSeguir`).
     */
    function conexionPermite() {
        var conexion = navigator.connection;
        if (!conexion) return true;
        if (conexion.saveData) return false;
        if (conexion.effectiveType && /^(slow-2g|2g)$/.test(conexion.effectiveType)) return false;
        return true;
    }

    /** Segundos de vídeo disponibles por delante del punto de reproducción. */
    function colchonSegundos() {
        var video = document.querySelector('video');
        if (!video || !video.buffered || !video.buffered.length) return 0;
        for (var i = 0; i < video.buffered.length; i++) {
            if (video.buffered.end(i) > video.currentTime) {
                return video.buffered.end(i) - video.currentTime;
            }
        }
        return 0;
    }

    function capturarPlaylist(url) {
        if (!url || typeof url !== 'string') return;
        if (url.indexOf('.m3u8') === -1) return;
        if (playlists.indexOf(url) !== -1) return;
        playlists.push(url);
        if (playlists.length > 12) playlists.shift();
    }

    function anotarPedido(url) {
        if (!url || typeof url !== 'string') return;
        if (esNuestraPeticion) return;              // las nuestras no cuentan como del reproductor
        if (url.indexOf('.m3u8') !== -1) return;    // los manifiestos se piden siempre
        try {
            pedidos.set(url, Date.now());
            enVuelo.add(url);
            // Poda: no hace falta recordar miles de URLs.
            if (pedidos.size > 800) {
                var corte = Date.now() - 120000;
                pedidos.forEach(function (marca, clave) {
                    if (marca < corte) pedidos.delete(clave);
                });
            }
        } catch (error) { /* nada */ }
    }

    function engancharRed() {
        try {
            if (window.fetch && !window.fetch.__abnEnvuelta) {
                var fetchOriginal = window.fetch;
                function fetchEnvuelto(recurso) {
                    var url = null;
                    try {
                        url = typeof recurso === 'string' ? recurso : (recurso && recurso.url);
                        capturarPlaylist(url);
                        anotarPedido(url);
                    } catch (error) { /* nada */ }
                    var respuesta = fetchOriginal.apply(this, arguments);
                    try {
                        if (respuesta && respuesta.finally && url) {
                            respuesta.finally(function () { enVuelo.delete(url); }).catch(function () {});
                        }
                    } catch (error) { /* nada */ }
                    return respuesta;
                }
                Object.defineProperty(fetchEnvuelto, '__abnEnvuelta', { value: true, enumerable: false });
                fetchEnvuelto.toString = function () { return fetchOriginal.toString(); };
                window.fetch = fetchEnvuelto;
            }
        } catch (error) { /* fetch no sustituible */ }

        try {
            var abrirOriginal = XMLHttpRequest.prototype.open;
            if (!abrirOriginal.__abnEnvuelta) {
                function abrirEnvuelto(metodo, url) {
                    try {
                        capturarPlaylist(url);
                        anotarPedido(url);
                        if (url) {
                            var peticion = this;
                            peticion.addEventListener('loadend', function () { enVuelo.delete(url); });
                        }
                    } catch (error) { /* nada */ }
                    return abrirOriginal.apply(this, arguments);
                }
                Object.defineProperty(abrirEnvuelto, '__abnEnvuelta', { value: true, enumerable: false });
                abrirEnvuelto.toString = function () { return abrirOriginal.toString(); };
                XMLHttpRequest.prototype.open = abrirEnvuelto;
            }
        } catch (error) { /* nada */ }
    }

    function dormir(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    /** ¿Conviene seguir descargando? Frena si el reproductor necesita el ancho de banda. */
    function puedeSeguir() {
        if (precarga.cancelada) return false;
        if (!minutosPrecarga()) return false;
        if (!conexionPermite()) return false;
        if (precarga.bytes >= MAX_BYTES_PRECARGA) return false;
        var video = document.querySelector('video');
        if (video) {
            if (video.readyState < 3) return false;              // el reproductor está falto de datos
            // Con menos de 45 s de colchón, precargar es quitarle ancho de banda a la reproducción.
            if (colchonSegundos() < 45) return false;
            if (reproductores.some(function (estado) {
                try { return estado.player.getState && estado.player.getState() === 'buffering'; }
                catch (error) { return false; }
            })) return false;
        }
        return true;
    }

    function segmentosDesdePlaylist(texto, baseUrl) {
        var salida = [];
        var duracion = 0;
        var lineas = texto.split('\n');
        for (var i = 0; i < lineas.length; i++) {
            var linea = lineas[i].trim();
            if (linea.indexOf('#EXTINF:') === 0) {
                duracion = parseFloat(linea.slice(8)) || 0;
                continue;
            }
            if (!linea || linea.charAt(0) === '#') continue;
            salida.push({ url: new URL(linea, baseUrl).href, duracion: duracion || 10 });
        }
        return salida;
    }

    async function precargar() {
        if (precarga.activa) return;
        var minutos = minutosPrecarga();
        if (!minutos || !playlists.length || !conexionPermite()) return;
        if (colchonSegundos() < 45) return;   // sin margen, no se toca la red

        precarga.activa = true;
        precarga.cancelada = false;
        try {
            var playlistUrl = playlists[playlists.length - 1];
            var respuesta = await fetch(playlistUrl, { cache: 'default' });
            if (!respuesta.ok) return;
            var texto = await respuesta.text();

            // Si el manifiesto es un master, bajar al índice real.
            if (texto.indexOf('#EXT-X-STREAM-INF') !== -1) {
                var hijo = segmentosDesdePlaylist(texto, playlistUrl)[0];
                if (!hijo) return;
                var respuestaHijo = await fetch(hijo.url, { cache: 'default' });
                if (!respuestaHijo.ok) return;
                playlistUrl = hijo.url;
                texto = await respuestaHijo.text();
            }

            var segmentos = segmentosDesdePlaylist(texto, playlistUrl);
            if (!segmentos.length) return;

            var video = document.querySelector('video');
            var posicion = video && isFinite(video.currentTime) ? video.currentTime : 0;
            // Desde el borde del buffer, no desde el playhead: lo anterior ya lo tiene el reproductor.
            var yaTiene = colchonSegundos() > 0 ? posicion + colchonSegundos() : posicion;
            var objetivo = posicion + minutos * 60;

            var acumulado = 0;
            for (var i = 0; i < segmentos.length; i++) {
                var inicioSegmento = acumulado;
                acumulado += segmentos[i].duracion;
                if (acumulado <= yaTiene + 2) continue;        // el reproductor ya lo tiene
                if (acumulado > objetivo) break;               // más allá del objetivo
                if (!puedeSeguir()) break;

                var urlSegmento = segmentos[i].url;

                // ABN-050: no duplicar. Si el reproductor lo pidió o lo está bajando, se salta.
                if (precargados.has(urlSegmento) || enVuelo.has(urlSegmento) || pedidos.has(urlSegmento)) {
                    precarga.saltados += 1;
                    continue;
                }

                try {
                    esNuestraPeticion = true;
                    var r = await fetch(urlSegmento, { cache: 'default' });
                    if (r && r.ok) {
                        var cuerpo = await r.arrayBuffer();
                        precarga.bytes += cuerpo.byteLength;
                        precarga.descargados += 1;
                        precargados.add(urlSegmento);
                        if (precargados.size > 900) precargados.clear();
                    }
                } catch (error) {
                    /* un segmento que falla no debe cortar la precarga entera */
                } finally {
                    esNuestraPeticion = false;
                }
                await dormir(PAUSA_ENTRE_SEGMENTOS_MS);
            }
        } catch (error) {
            /* silencioso: es una mejora, no un requisito */
        } finally {
            precarga.activa = false;
        }
    }

    function cancelarPrecarga() {
        precarga.cancelada = true;
    }

    window.addEventListener('pagehide', cancelarPrecarga);
    window.addEventListener('beforeunload', cancelarPrecarga);

    // ── Arranque ────────────────────────────────────────────────────────────────

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', escanearVideos, { once: true });
    } else {
        escanearVideos();
    }

    try {
        new MutationObserver(escanearVideos).observe(document.documentElement, { childList: true, subtree: true });
    } catch (error) {
        /* sin observador, queda el barrido inicial */
    }

    if (window.jwplayer && typeof window.jwplayer === 'function') {
        try {
            vigilar(window.jwplayer());
        } catch (error) {
            /* aún no hay instancia */
        }
    }

    // ABN-049: el gancho de MediaSource debe existir antes de que el reproductor cree el buffer.
    if (!engancharMediaSource()) {
        // Si el prototipo aún no está (raro), se reintenta en cuanto haya `video`.
        var reintento = setInterval(function () {
            if (engancharMediaSource()) clearInterval(reintento);
        }, 300);
        setTimeout(function () { clearInterval(reintento); }, 15000);
    }

    // ABN-048: capturar la playlist y precargar cuando el usuario lo pida.
    engancharRed();
    setInterval(function () {
        if (!minutosPrecarga()) return;
        precargar();
    }, 15000);

    setInterval(recortarBufferVisto, 10000);
})();
