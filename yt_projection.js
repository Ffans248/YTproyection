// ============================================================================
// YouTube Projection - Modulo para Holyrics (v2.24.0+)
// Busca videos en YouTube o reproduce desde URL sin publicidad usando
// yt-dlp + ffmpeg y reproduccion nativa en el reproductor de Holyrics.
// ============================================================================

function info() {
    return {
        id: 'yt_projection',
        name: 'YouTube Projection',
        description:
            '<html>Reproduce videos de YouTube directamente en Holyrics <b>sin anuncios</b>.'
            + '<br>Permite buscar videos por texto o pegar una URL directa,'
            + ' descargar/cachear en MP4 limpio y proyectar con el reproductor nativo.',
        min_version: '2.24.0',
        os_required: 'windows',
        available_in_main_window: true,
        available_in_bible_window: false,
        i18n: {
            name: {
                es: 'YouTube Projection',
                pt: 'YouTube Projection'
            },
            description: {
                es: '<html>Reproduce videos de YouTube directamente en Holyrics <b>sin anuncios</b>.'
                    + '<br>Busca videos o pega una URL para descargar en MP4 limpio y proyectar.',
                pt: '<html>Reproduz vídeos do YouTube diretamente no Holyrics <b>sem anúncios</b>.'
                    + '<br>Pesquise vídeos ou cole uma URL para baixar em MP4 limpo e projetar.'
            }
        },
        permissions: [
            { type: 'advanced', key: 'allowed_files' },
            { type: 'advanced', key: 'files_mkdir' },
            { type: 'advanced', key: 'files_delete' }
        ]
    };
}

function settings(moduleInfo) {
    var arr = [];

    arr.push({
        id: 'quality',
        name: 'Calidad máxima de video',
        type: 'string',
        allowed_values: ['1080', '720', '480', 'best'],
        default_value: '1080'
    });

    arr.push({
        id: 'search_limit',
        name: 'Cantidad de resultados en búsqueda',
        type: 'number',
        min: 3,
        max: 20,
        default_value: 10
    });

    arr.push({
        id: 'output_folder',
        name: 'Carpeta en Videos de Holyrics',
        type: 'string',
        max_length: 64,
        cols: 24,
        default_value: 'YouTube'
    });

    arr.push({
        id: 'default_volume',
        name: 'Volumen predeterminado',
        type: 'number',
        min: 0,
        max: 100,
        component: 'slider',
        unit: '%',
        default_value: 100
    });

    arr.push({
        id: 'auto_play',
        name: 'Reproducir inmediatamente al terminar descarga',
        type: 'boolean',
        default_value: true
    });

    arr.push({
        id: 'sponsorblock',
        name: 'Omitir segmentos patrocinados (SponsorBlock)',
        type: 'boolean',
        default_value: false
    });

    arr.push({
        id: 'helper_file',
        name: 'Ruta del helper en pestaña Archivos',
        type: 'string',
        max_length: 128,
        cols: 32,
        default_value: 'yt_projection/yt_helper.bat'
    });

    arr.push({
        id: 'download_timeout_sec',
        name: 'Tiempo máximo de descarga (segundos)',
        type: 'number',
        min: 30,
        max: 1800,
        default_value: 300
    });

    arr.push({
        id: 'seek_step_sec',
        name: 'Salto de línea de tiempo (segundos)',
        type: 'number',
        min: 1,
        max: 300,
        default_value: 10
    });

    return arr;
}

// ----------------------------------------------------------------------------
// Utilidades ES5.1
// ----------------------------------------------------------------------------

function ytpStartsWith(str, prefix) {
    var s = String(str || '');
    var p = String(prefix || '');
    return s.indexOf(p) === 0;
}

function ytpTrim(str) {
    return String(str == null ? '' : str).replace(/^\s+|\s+$/g, '');
}

function ytpGetCfg(mod) {
    var s = (mod && mod.settings) ? mod.settings : {};
    var folder = ytpTrim(s.output_folder);
    if (!folder) {
        folder = 'YouTube';
    }
    var helperFile = ytpTrim(s.helper_file);
    if (!helperFile) {
        helperFile = 'yt_projection/yt_helper.bat';
    }
    var limit = parseInt(s.search_limit, 10);
    if (isNaN(limit) || limit < 3 || limit > 20) {
        limit = 10;
    }
    var vol = parseInt(s.default_volume, 10);
    if (isNaN(vol) || vol < 0 || vol > 100) {
        vol = 100;
    }
    var timeoutSec = parseInt(s.download_timeout_sec, 10);
    if (isNaN(timeoutSec) || timeoutSec < 30 || timeoutSec > 1800) {
        timeoutSec = 300;
    }
    var seekStep = parseInt(s.seek_step_sec, 10);
    if (isNaN(seekStep) || seekStep < 1 || seekStep > 300) {
        seekStep = 10;
    }
    return {
        quality: ytpTrim(s.quality) || '1080',
        search_limit: limit,
        output_folder: folder,
        default_volume: vol,
        auto_play: (s.auto_play !== false),
        sponsorblock: (s.sponsorblock === true),
        helper_file: helperFile,
        download_timeout_sec: timeoutSec,
        seek_step_sec: seekStep
    };
}

function ytpIsYouTubeUrl(text) {
    var s = ytpTrim(text);
    if (!s) {
        return false;
    }
    return /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(s);
}

function ytpCheckHelperReady(cfg) {
    if (!h.files.fileExists(cfg.helper_file)) {
        h.error(
            'No se encontró el archivo "' + cfg.helper_file + '" en la pestaña Archivos de Holyrics.\n\n'
            + 'Ejecuta install.ps1 o copia la carpeta helper a:\n'
            + 'Holyrics\\files\\media\\file\\yt_projection\\'
        );
        return false;
    }
    if (!h.isAllowedFileToExecute(cfg.helper_file)) {
        h.error(
            'El archivo "' + cfg.helper_file + '" no tiene permiso de ejecución.\n\n'
            + 'Habilítalo en Holyrics:\n'
            + 'Archivo > Configuraciones > Avanzado > JavaScript > Configuraciones > Archivos permitidos'
        );
        return false;
    }
    return true;
}

function ytpParsePercent(percentText) {
    var m = String(percentText || '').match(/(\d+(?:\.\d+)?)/);
    if (!m) {
        return null;
    }
    var val = parseFloat(m[1]);
    if (isNaN(val)) {
        return null;
    }
    if (val < 0) { val = 0; }
    if (val > 100) { val = 100; }
    return Math.round(val);
}

function ytpRunHelper(cfg, payload, timeoutMs, onLine, onProc) {
    var b64 = h.base64Encode(JSON.stringify(payload));
    var stdoutBuf = '';
    var stderrBuf = '';
    var resultObj = null;
    var finishResult = null;

    function handleLine(rawLine) {
        var line = String(rawLine || '').replace(/\r$/, '');
        if (!line) {
            return;
        }
        if (ytpStartsWith(line, 'RESULT:')) {
            try {
                resultObj = JSON.parse(line.substring(7));
            } catch (e) {
                resultObj = { ok: false, error: 'Respuesta JSON inválida del helper: ' + e };
            }
            return;
        }
        if (onLine) {
            onLine(line);
        }
    }

    var proc = h.process(cfg.helper_file, {
        cli: [b64],
        timeout: timeoutMs || 5000,
        on_message: function (buf) {
            stdoutBuf += String(buf.readString() || '');
            var idx;
            while ((idx = stdoutBuf.indexOf('\n')) !== -1) {
                var line = stdoutBuf.substring(0, idx);
                stdoutBuf = stdoutBuf.substring(idx + 1);
                handleLine(line);
            }
        },
        on_error: function (buf) {
            stderrBuf += String(buf.readString() || '');
        },
        on_finish: function (res) {
            finishResult = res;
        }
    });

    if (onProc) {
        onProc(proc);
    }

    var code = proc.awaitFor();

    if (stdoutBuf) {
        var tailLines = stdoutBuf.split('\n');
        for (var i = 0; i < tailLines.length; i++) {
            handleLine(tailLines[i]);
        }
        stdoutBuf = '';
    }

    if (resultObj !== null) {
        return resultObj;
    }

    var errMsg = ytpTrim(stderrBuf);
    if (!errMsg && typeof finishResult === 'string' && ytpTrim(finishResult)) {
        errMsg = ytpTrim(finishResult);
    }
    if (!errMsg) {
        errMsg = (code === null)
            ? 'La operación excedió el tiempo límite o fue cancelada.'
            : ('El helper finalizó con código ' + code + ' sin devolver resultado.');
    }
    return { ok: false, error: errMsg };
}

function ytpRunAsyncJob(cfg, startPayload, maxWaitMs, evt, isCancelledFn) {
    var startRes = ytpRunHelper(cfg, startPayload, 5000, null, null);
    if (!startRes || !startRes.ok) {
        return startRes || { ok: false, error: 'No se pudo iniciar la operación.' };
    }
    if (startRes.done) {
        return startRes.result || { ok: false, error: 'Respuesta vacía del helper.' };
    }

    var jobId = startRes.job_id;
    var elapsed = 0;
    var pollErrors = 0;

    while (elapsed < maxWaitMs && !isCancelledFn()) {
        h.sleep(250);
        elapsed += 250;
        if (isCancelledFn()) {
            break;
        }
        h.sleep(250);
        elapsed += 250;
        if (isCancelledFn()) {
            break;
        }

        var st = ytpRunHelper(cfg, { action: 'status', job_id: jobId }, 5000, null, null);
        if (!st || !st.ok) {
            pollErrors++;
            if (pollErrors >= 3) {
                ytpRunHelper(cfg, { action: 'cancel', job_id: jobId }, 5000, null, null);
                return {
                    ok: false,
                    error: (st && st.error) ? st.error : 'Se perdió la comunicación con el proceso de descarga.'
                };
            }
            continue;
        }
        pollErrors = 0;

        if (typeof st.progress === 'number') {
            evt.setProgress(st.progress);
        }
        if (st.message) {
            evt.setMessage(String(st.message));
        }
        if (st.detail) {
            evt.setLog(String(st.detail));
        }

        if (st.state === 'done' || st.state === 'error') {
            return st.result || { ok: false, error: 'El trabajo finalizó sin devolver resultado.' };
        }
    }

    ytpRunHelper(cfg, { action: 'cancel', job_id: jobId }, 5000, null, null);
    return {
        ok: false,
        error: isCancelledFn() ? 'Operación cancelada.' : 'La operación excedió el tiempo límite.'
    };
}

function ytpWaitForVideoFile(relPath, maxWaitMs) {
    var waited = 0;
    var step = 250;
    while (waited < maxWaitMs) {
        if (h.files.videoExists(relPath)) {
            return true;
        }
        h.sleep(step);
        waited += step;
    }
    return h.files.videoExists(relPath);
}

function ytpPlayOrQueueVideo(cfg, relPath, title, opts) {
    var mode = (opts && opts.mode) ? opts.mode : (cfg.auto_play ? 'Reproducir ahora' : 'Agregar a la lista');
    var startTime = opts && opts.start_time ? ytpTrim(opts.start_time) : '';
    var stopTime = opts && opts.stop_time ? ytpTrim(opts.stop_time) : '';

    ytpWaitForVideoFile(relPath, 3500);

    var playSettings = {
        volume: cfg.default_volume
    };
    if (startTime) {
        playSettings.start_time = startTime;
    }
    if (stopTime) {
        playSettings.stop_time = stopTime;
    }

    if (mode === 'Agregar a la lista') {
        var r = h.hly('AddToPlaylist', {
            items: [
                {
                    type: 'video',
                    name: relPath,
                    settings: playSettings
                }
            ]
        });
        if (r && r.status && r.status !== 'ok') {
            h.notificationError('No se pudo agregar a la lista: ' + (r.error || r.status), 7);
            return;
        }
        h.notification('Agregado a la lista de medios: ' + (title || relPath), 5);
        return;
    }

    h.playVideo(relPath, playSettings);
    h.notification('Reproduciendo: ' + (title || relPath), 4);
}

function ytpDownloadAndExecute(cfg, opts) {
    if (!ytpCheckHelperReady(cfg)) {
        return;
    }

    var cancelled = false;
    var timeoutMs = cfg.download_timeout_sec * 1000;

    h.popupWorker({
        title: 'Preparando video de YouTube...',
        cancelable: true,
        on_cancel: function () {
            cancelled = true;
        },
        action: function (evt) {
            evt.setMessage('Iniciando descarga sin anuncios...');
            evt.setLog(opts.title ? String(opts.title) : String(opts.url));
            evt.setProgress(0);

            var payload = {
                action: 'start_download',
                url: opts.url,
                title: opts.title || '',
                quality: cfg.quality,
                output_folder: cfg.output_folder,
                sponsorblock: cfg.sponsorblock
            };

            return ytpRunAsyncJob(cfg, payload, timeoutMs, evt, function () {
                return cancelled;
            });
        },
        callback: function (res, err) {
            if (cancelled) {
                h.notificationWarning('Descarga cancelada.', 4);
                return;
            }
            if (err) {
                h.notificationError('Error al descargar video: ' + err, 8);
                return;
            }
            if (!res || !res.ok) {
                h.error('No se pudo descargar el video:\n\n' + ((res && res.error) ? res.error : 'Error desconocido'));
                return;
            }

            var relPath = cfg.output_folder + '/' + res.filename;
            if (res.cached) {
                h.notification('Cargado desde caché (sin anuncios): ' + res.title, 4);
            }
            ytpPlayOrQueueVideo(cfg, relPath, res.title, opts);
        }
    });
}

function ytpSearchAndPlayFlow(cfg, initialQuery, modeOverride) {
    if (!ytpCheckHelperReady(cfg)) {
        return;
    }

    var query = ytpTrim(initialQuery);
    var selectedMode = modeOverride || (cfg.auto_play ? 'Reproducir ahora' : 'Agregar a la lista');

    if (!query) {
        var form = h.input([
            {
                id: 'query',
                name: 'Buscar en YouTube (o pegar URL)',
                type: 'string',
                max_length: 512,
                cols: 42
            },
            {
                id: 'mode',
                name: 'Acción al finalizar',
                type: 'string',
                allowed_values: ['Reproducir ahora', 'Agregar a la lista'],
                default_value: selectedMode
            }
        ]);
        if (form == null) {
            return;
        }
        query = ytpTrim(form.query);
        selectedMode = form.mode || selectedMode;
    }

    if (!query) {
        h.notificationWarning('Ingresa un texto de búsqueda o una URL de YouTube.', 5);
        return;
    }

    if (ytpIsYouTubeUrl(query)) {
        ytpDownloadAndExecute(cfg, {
            url: query,
            mode: selectedMode
        });
        return;
    }

    var cancelled = false;

    h.popupWorker({
        title: 'Buscando en YouTube...',
        cancelable: true,
        on_cancel: function () {
            cancelled = true;
        },
        action: function (evt) {
            evt.setMessage('Consultando resultados para: ' + query);
            return ytpRunAsyncJob(
                cfg,
                {
                    action: 'start_search',
                    query: query,
                    limit: cfg.search_limit
                },
                60000,
                evt,
                function () {
                    return cancelled;
                }
            );
        },
        callback: function (res, err) {
            if (cancelled) {
                return;
            }
            if (err) {
                h.notificationError('Error en búsqueda: ' + err, 8);
                return;
            }
            if (!res || !res.ok) {
                h.error('No se pudo buscar en YouTube:\n\n' + ((res && res.error) ? res.error : 'Error desconocido'));
                return;
            }
            var items = res.items || [];
            if (items.length === 0) {
                h.notificationWarning('No se encontraron videos para "' + query + '".', 5);
                return;
            }

            var choices = [];
            for (var i = 0; i < items.length; i++) {
                var it = items[i];
                var meta = [];
                if (it.channel) { meta.push(it.channel); }
                if (it.duration_str) { meta.push(it.duration_str); }
                var suffix = meta.length > 0 ? ('  —  ' + meta.join(' | ')) : '';
                choices.push({
                    label: it.title + suffix,
                    title: it.title,
                    url: it.url,
                    id: it.id
                });
            }

            var picked = h.itemChooser('YouTube: ' + query, choices);
            if (picked == null) {
                return;
            }

            ytpDownloadAndExecute(cfg, {
                url: picked.url,
                title: picked.title,
                mode: selectedMode
            });
        }
    });
}

function ytpUrlFlow(cfg, presetUrl, modeOverride) {
    if (!ytpCheckHelperReady(cfg)) {
        return;
    }

    var defaultUrl = ytpTrim(presetUrl);
    if (!defaultUrl) {
        try {
            var clip = ytpTrim(h.getClipboard());
            if (ytpIsYouTubeUrl(clip)) {
                defaultUrl = clip;
            }
        } catch (e) {
            // ignorar si no se puede leer el portapapeles
        }
    }

    var defaultMode = modeOverride || (cfg.auto_play ? 'Reproducir ahora' : 'Agregar a la lista');

    var form = h.input([
        {
            id: 'url',
            name: 'URL del video de YouTube',
            type: 'string',
            max_length: 512,
            cols: 44,
            default_value: defaultUrl
        },
        {
            id: 'mode',
            name: 'Acción al finalizar',
            type: 'string',
            allowed_values: ['Reproducir ahora', 'Agregar a la lista'],
            default_value: defaultMode
        },
        {
            id: 'start_time',
            name: 'Inicio opcional (MM:SS)',
            type: 'string',
            max_length: 16,
            cols: 12,
            default_value: ''
        },
        {
            id: 'stop_time',
            name: 'Fin opcional (MM:SS)',
            type: 'string',
            max_length: 16,
            cols: 12,
            default_value: ''
        }
    ]);

    if (form == null) {
        return;
    }

    var url = ytpTrim(form.url);
    if (!url) {
        h.notificationWarning('Ingresa una URL de YouTube.', 5);
        return;
    }

    ytpDownloadAndExecute(cfg, {
        url: url,
        mode: form.mode || defaultMode,
        start_time: form.start_time,
        stop_time: form.stop_time
    });
}

function ytpCachedVideosFlow(cfg) {
    var list = [];
    try {
        list = h.files.getVideos(cfg.output_folder) || [];
    } catch (e) {
        list = [];
    }

    var choices = [];
    for (var i = 0; i < list.length; i++) {
        var f = list[i];
        if (!f || f.is_dir) {
            continue;
        }
        choices.push({
            label: f.name,
            filename: f.name
        });
    }

    if (choices.length === 0) {
        h.notificationWarning('No hay videos guardados en "' + cfg.output_folder + '".', 5);
        return;
    }

    choices.sort(function (a, b) {
        var la = String(a.label).toLowerCase();
        var lb = String(b.label).toLowerCase();
        if (la < lb) { return -1; }
        if (la > lb) { return 1; }
        return 0;
    });

    var picked = h.itemChooser('Videos de YouTube guardados', choices);
    if (picked == null) {
        return;
    }

    var relPath = cfg.output_folder + '/' + picked.filename;
    ytpPlayOrQueueVideo(cfg, relPath, picked.filename, { mode: 'Reproducir ahora' });
}

function ytpClearCacheFlow(cfg) {
    var list = [];
    try {
        list = h.files.getVideos(cfg.output_folder) || [];
    } catch (e) {
        list = [];
    }

    var filesToDelete = [];
    for (var i = 0; i < list.length; i++) {
        if (list[i] && !list[i].is_dir) {
            filesToDelete.push(list[i].name);
        }
    }

    if (filesToDelete.length === 0) {
        h.notification('La caché en "' + cfg.output_folder + '" ya está vacía.', 4);
        return;
    }

    var ok = h.confirm(
        'Se eliminarán ' + filesToDelete.length + ' video(s) guardados en "' + cfg.output_folder + '".\n¿Deseas continuar?',
        'Limpiar caché de YouTube'
    );
    if (!ok) {
        return;
    }

    var deleted = 0;
    for (var j = 0; j < filesToDelete.length; j++) {
        try {
            var res = h.files.deleteFile('video/' + cfg.output_folder + '/' + filesToDelete[j]);
            if (res) {
                deleted++;
            }
        } catch (err) {
            h.log('yt_projection clear_cache error: ' + err);
        }
    }

    h.notification('Se eliminaron ' + deleted + ' video(s) de la caché.', 5);
}

// ----------------------------------------------------------------------------
// Controles de reproduccion y linea de tiempo
// ----------------------------------------------------------------------------

function ytpPad2(n) {
    return (n < 10 ? '0' : '') + n;
}

function ytpFormatMs(ms) {
    var totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    var hr = Math.floor(totalSec / 3600);
    var min = Math.floor((totalSec % 3600) / 60);
    var sec = totalSec % 60;
    if (hr > 0) {
        return hr + ':' + ytpPad2(min) + ':' + ytpPad2(sec);
    }
    return ytpPad2(min) + ':' + ytpPad2(sec);
}

function ytpParseTimeToMs(str) {
    var s = ytpTrim(str);
    if (!s) {
        return null;
    }
    var parts = s.split(':');
    if (parts.length === 1) {
        if (!/^\d+$/.test(parts[0])) { return null; }
        return parseInt(parts[0], 10) * 1000;
    }
    if (parts.length === 2) {
        if (!/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) { return null; }
        var m2 = parseInt(parts[0], 10);
        var s2 = parseInt(parts[1], 10);
        if (s2 >= 60) { return null; }
        return (m2 * 60 + s2) * 1000;
    }
    if (parts.length === 3) {
        if (!/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1]) || !/^\d+$/.test(parts[2])) { return null; }
        var h3 = parseInt(parts[0], 10);
        var m3 = parseInt(parts[1], 10);
        var s3 = parseInt(parts[2], 10);
        if (m3 >= 60 || s3 >= 60) { return null; }
        return (h3 * 3600 + m3 * 60 + s3) * 1000;
    }
    return null;
}

function ytpGetActivePlayer() {
    var player = h.getPlayer();
    if (player == null || player.getDuration() <= 0) {
        h.notificationWarning('No hay ningún video cargado en el reproductor.', 4);
        return null;
    }
    return player;
}

function ytpClampSeekMs(targetMs, durationMs) {
    var maxMs = Math.max(0, durationMs - 500);
    if (targetMs < 0) { return 0; }
    if (targetMs > maxMs) { return maxMs; }
    return Math.round(targetMs);
}

function ytpSeekBySeconds(deltaSeconds) {
    var player = ytpGetActivePlayer();
    if (player == null) {
        return;
    }
    var duration = player.getDuration();
    var current = player.getCurrentTime();
    var target = ytpClampSeekMs(current + (deltaSeconds * 1000), duration);
    player.setCurrentTime(target);
    h.notification(ytpFormatMs(target) + ' / ' + ytpFormatMs(duration), 2);
}

function ytpSeekToTimeStr(timeStr) {
    var player = ytpGetActivePlayer();
    if (player == null) {
        return;
    }
    var parsed = ytpParseTimeToMs(timeStr);
    if (parsed === null) {
        h.notificationError('Formato de tiempo inválido. Usa SS, MM:SS o HH:MM:SS.', 5);
        return;
    }
    var duration = player.getDuration();
    var target = ytpClampSeekMs(parsed, duration);
    player.setCurrentTime(target);
    h.notification(ytpFormatMs(target) + ' / ' + ytpFormatMs(duration), 2);
}

function ytpSeekToDialog() {
    var player = ytpGetActivePlayer();
    if (player == null) {
        return;
    }
    var duration = player.getDuration();
    var current = player.getCurrentTime();
    var curPct = Math.round((current / duration) * 100);
    if (curPct < 0) { curPct = 0; }
    if (curPct > 100) { curPct = 100; }
    var curStr = ytpFormatMs(current);
    var durStr = ytpFormatMs(duration);

    var form = h.input([
        {
            id: 'percent',
            name: 'Línea de tiempo (' + curStr + ' / ' + durStr + ')',
            type: 'number',
            min: 0,
            max: 100,
            component: 'slider',
            unit: '%',
            default_value: curPct
        },
        {
            id: 'time',
            name: 'O ir a tiempo exacto (MM:SS)',
            type: 'string',
            max_length: 16,
            cols: 12,
            default_value: ''
        }
    ]);

    if (form == null) {
        return;
    }

    var target;
    var timeInput = ytpTrim(form.time);
    if (timeInput) {
        var parsed = ytpParseTimeToMs(timeInput);
        if (parsed === null) {
            h.notificationError('Formato de tiempo inválido. Usa SS, MM:SS o HH:MM:SS.', 5);
            return;
        }
        target = ytpClampSeekMs(parsed, duration);
    } else {
        var pct = Number(form.percent);
        if (isNaN(pct)) { pct = curPct; }
        target = ytpClampSeekMs((pct / 100) * duration, duration);
    }

    player.setCurrentTime(target);
    h.notification(ytpFormatMs(target) + ' / ' + durStr, 2);
}

function ytpTogglePlayPause() {
    var player = ytpGetActivePlayer();
    if (player == null) {
        return;
    }
    if (player.isPlaying()) {
        player.pause();
    } else {
        player.play();
    }
}

function ytpStopPlayer() {
    var player = h.getPlayer();
    if (player != null) {
        player.stop();
    }
}

// ----------------------------------------------------------------------------
// Acciones del Modulo
// ----------------------------------------------------------------------------

function actions(mod) {
    var arr = [];
    var initCfg = ytpGetCfg(mod);

    arr.push({
        id: 'search_youtube',
        name: 'Buscar en YouTube',
        icon: 'search',
        action: function (evt) {
            ytpSearchAndPlayFlow(ytpGetCfg(mod), null, null);
        }
    });

    arr.push({
        id: 'play_url',
        name: 'Reproducir URL',
        icon: 'ondemand_video',
        action: function (evt) {
            ytpUrlFlow(ytpGetCfg(mod), null, null);
        }
    });

    arr.push({
        id: 'seek_back',
        name: 'Retroceder -' + initCfg.seek_step_sec + 's',
        icon: 'fast_rewind',
        action: function (evt) {
            ytpSeekBySeconds(-ytpGetCfg(mod).seek_step_sec);
        }
    });

    arr.push({
        id: 'toggle_play_pause',
        name: 'Play / Pausa',
        icon: 'play_arrow',
        action: function (evt) {
            ytpTogglePlayPause();
        },
        status: function (evt) {
            var player = h.getPlayer();
            if (player != null && player.isPlaying()) {
                return { iconColor: 'green' };
            }
            return null;
        }
    });

    arr.push({
        id: 'seek_forward',
        name: 'Avanzar +' + initCfg.seek_step_sec + 's',
        icon: 'fast_forward',
        action: function (evt) {
            ytpSeekBySeconds(ytpGetCfg(mod).seek_step_sec);
        }
    });

    arr.push({
        id: 'seek_to',
        name: 'Ir a tiempo...',
        icon: 'schedule',
        action: function (evt) {
            ytpSeekToDialog();
        }
    });

    arr.push({
        id: 'stop_video',
        name: 'Detener',
        icon: 'stop',
        action: function (evt) {
            ytpStopPlayer();
        }
    });

    arr.push({
        id: 'cached_videos',
        name: 'Videos guardados',
        icon: 'video_library',
        action: function (evt) {
            ytpCachedVideosFlow(ytpGetCfg(mod));
        }
    });

    arr.push({
        id: 'clear_cache',
        name: 'Limpiar caché',
        icon: 'delete_sweep',
        action: function (evt) {
            ytpClearCacheFlow(ytpGetCfg(mod));
        }
    });

    return arr;
}

function publicActions(mod) {
    var arr = [];

    arr.push({
        id: 'search_youtube',
        name: 'Buscar y reproducir de YouTube',
        description: 'Abre el buscador de YouTube para reproducir o agregar a la lista sin anuncios.',
        icon: 'search',
        unavailable_for: 'trigger',
        action: function (evt) {
            ytpSearchAndPlayFlow(ytpGetCfg(mod), null, null);
        }
    });

    arr.push({
        id: 'play_url',
        name: 'Reproducir URL de YouTube',
        description: 'Descarga (o usa caché) y reproduce una URL de YouTube sin anuncios.',
        icon: 'ondemand_video',
        unavailable_for: 'trigger',
        input: [
            {
                id: 'url',
                name: 'URL de YouTube',
                type: 'string',
                max_length: 512,
                cols: 44
            },
            {
                id: 'mode',
                name: 'Acción',
                type: 'string',
                allowed_values: ['Reproducir ahora', 'Agregar a la lista'],
                default_value: 'Reproducir ahora'
            }
        ],
        action: function (evt) {
            var cfg = ytpGetCfg(mod);
            var url = (evt && evt.input) ? ytpTrim(evt.input.url) : '';
            var mode = (evt && evt.input && evt.input.mode) ? evt.input.mode : null;
            if (!url) {
                ytpUrlFlow(cfg, null, mode);
                return;
            }
            ytpDownloadAndExecute(cfg, {
                url: url,
                mode: mode || (cfg.auto_play ? 'Reproducir ahora' : 'Agregar a la lista')
            });
        }
    });

    arr.push({
        id: 'seek_back',
        name: 'Retroceder en línea de tiempo',
        description: 'Retrocede el video actual los segundos indicados (o el paso configurado).',
        icon: 'fast_rewind',
        unavailable_for: 'trigger',
        input: [
            {
                id: 'seconds',
                name: 'Segundos a retroceder',
                type: 'number',
                min: 1,
                max: 300,
                default_value: 10
            }
        ],
        action: function (evt) {
            var sec = (evt && evt.input && evt.input.seconds) ? Number(evt.input.seconds) : ytpGetCfg(mod).seek_step_sec;
            if (isNaN(sec) || sec <= 0) {
                sec = ytpGetCfg(mod).seek_step_sec;
            }
            ytpSeekBySeconds(-sec);
        }
    });

    arr.push({
        id: 'seek_forward',
        name: 'Avanzar en línea de tiempo',
        description: 'Avanza el video actual los segundos indicados (o el paso configurado).',
        icon: 'fast_forward',
        unavailable_for: 'trigger',
        input: [
            {
                id: 'seconds',
                name: 'Segundos a avanzar',
                type: 'number',
                min: 1,
                max: 300,
                default_value: 10
            }
        ],
        action: function (evt) {
            var sec = (evt && evt.input && evt.input.seconds) ? Number(evt.input.seconds) : ytpGetCfg(mod).seek_step_sec;
            if (isNaN(sec) || sec <= 0) {
                sec = ytpGetCfg(mod).seek_step_sec;
            }
            ytpSeekBySeconds(sec);
        }
    });

    arr.push({
        id: 'seek_to',
        name: 'Ir a tiempo en línea de tiempo',
        description: 'Salta a un tiempo exacto (SS, MM:SS o HH:MM:SS) o abre el deslizador de tiempo.',
        icon: 'schedule',
        unavailable_for: 'trigger',
        input: [
            {
                id: 'time',
                name: 'Tiempo (opcional: MM:SS)',
                type: 'string',
                max_length: 16,
                cols: 12,
                default_value: ''
            }
        ],
        action: function (evt) {
            var timeStr = (evt && evt.input) ? ytpTrim(evt.input.time) : '';
            if (!timeStr) {
                ytpSeekToDialog();
                return;
            }
            ytpSeekToTimeStr(timeStr);
        }
    });

    arr.push({
        id: 'toggle_play_pause',
        name: 'Play / Pausa del video',
        description: 'Alterna entre reproducir y pausar el video actual en Holyrics.',
        icon: 'play_arrow',
        unavailable_for: 'trigger',
        action: function (evt) {
            ytpTogglePlayPause();
        }
    });

    return arr;
}
