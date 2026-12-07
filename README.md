<<<<<<< HEAD
# YTproyection
Pluggin para reproducir vídeos de Youtube directamente desde Holyrics
=======
# YouTube Projection — Plugin para Holyrics

Módulo de JavaScript para **Holyrics (v2.24.0+ en Windows)** que permite **buscar videos en YouTube** o **ingresar una URL directa**, descargarlos en MP4 limpio **sin ningún tipo de publicidad** y reproducirlos de forma nativa dentro del reproductor de Holyrics (proyección pública, NDI, retorno y controles nativos).

---

## ¿Por qué no aparece publicidad?

1. El plugin utiliza `yt-dlp` para extraer únicamente el flujo de video + audio original del contenido (nunca carga anuncios pre-roll, mid-roll ni banners del reproductor web de YouTube).
2. `ffmpeg` une el video y audio en un archivo `.mp4` compatible (`H.264 + AAC`) dentro de la carpeta `Videos\YouTube` de Holyrics.
3. Holyrics reproduce ese `.mp4` con su motor nativo (`h.playVideo`), sin navegador ni cortes comerciales.
4. Además, cada video queda en **caché local** (`<título> [<video_id>].mp4`): si vuelves a reproducir el mismo video, inicia al instante sin volver a descargarlo.
5. Opcionalmente puedes activar **SponsorBlock** en la configuración del módulo para recortar segmentos patrocinados dentro del propio video.

---

## Estructura del proyecto

- [`yt_projection.js`](yt_projection.js): Código del módulo para importar en Holyrics.
- [`helper/yt_helper.bat`](helper/yt_helper.bat): Lanzador UTF-8 que ejecuta Holyrics mediante `h.process(...)`.
- [`helper/yt_helper.py`](helper/yt_helper.py): Script de Python 3 que consulta búsquedas y descarga/cachea videos con `yt-dlp` y `ffmpeg`.
- [`install.ps1`](install.ps1): Script PowerShell que copia el helper a la carpeta de Holyrics y verifica dependencias.

---

## Requisitos previos

1. **Holyrics** versión `2.24.0` o superior en Windows.
2. **Python 3** disponible en el `PATH`.
3. **yt-dlp** (`pip install -U yt-dlp`).
4. **ffmpeg** (`winget install Gyan.FFmpeg` o en el `PATH`).

> Tip: si prefieres no depender del `PATH` para `yt-dlp` o `ffmpeg`, también puedes colocar `yt-dlp.exe` y `ffmpeg.exe` dentro de `Holyrics\files\media\file\yt_projection\`.

---

## Instalación rápida

1. Abre PowerShell en la carpeta del proyecto y ejecuta:
   ```powershell
   .\install.ps1
   ```
   Si Holyrics está en una ruta personalizada, indícala con:
   ```powershell
   .\install.ps1 -HolyricsPath "D:\MiRuta\Holyrics"
   ```
   Esto copiará `yt_helper.bat` y `yt_helper.py` en `Holyrics\files\media\file\yt_projection\` y creará `Holyrics\files\media\video\YouTube\`.

2. En **Holyrics**, abre:
   `Archivo > Configuraciones > Avanzado > JavaScript > Módulos`
   - Crea un nuevo módulo, pega todo el contenido de `yt_projection.js`, guarda y marca la casilla para activarlo.

3. Autoriza la ejecución del helper en **Holyrics**:
   `Archivo > Configuraciones > Avanzado > JavaScript > Configuraciones > Archivos permitidos`
   - Agrega `yt_projection/yt_helper.bat` (o permite la extensión `bat`).

---

## Acciones disponibles en el panel de Módulos

- **Buscar en YouTube**: Abre un cuadro de búsqueda (también acepta una URL directa), muestra los resultados con canal y duración en un selector, descarga con barra de progreso cancelable y reproduce o agrega a la lista de medios.
- **Reproducir URL**: Pega una URL de YouTube (si tienes una en el portapapeles, la rellena automáticamente), permite elegir reproducir ahora o agregar a la lista, y opcionalmente definir `Inicio` y `Fin` (`MM:SS`).
- **Videos guardados**: Muestra todos los videos descargados en la carpeta configurada para reproducirlos al instante sin internet.
- **Limpiar caché**: Elimina los videos guardados en la carpeta de caché tras confirmar.

---

## Configuración del módulo

Desde el ícono de ajustes del módulo en Holyrics puedes configurar:

- **Calidad máxima de video**: `1080`, `720`, `480` o `best`.
- **Cantidad de resultados en búsqueda**: de `3` a `20` (por defecto `10`).
- **Carpeta en Videos de Holyrics**: por defecto `YouTube`.
- **Volumen predeterminado**: `0%` a `100%`.
- **Reproducir inmediatamente al terminar descarga**: activado por defecto.
- **Omitir segmentos patrocinados (SponsorBlock)**: opcional, desactivado por defecto.
- **Ruta del helper en pestaña Archivos**: por defecto `yt_projection/yt_helper.bat`.
- **Tiempo máximo de descarga (segundos)**: por defecto `300`.

---

## Solución de problemas

- **"No se encontró el archivo yt_projection/yt_helper.bat"**: Ejecuta `.\install.ps1` o verifica en la pestaña **Archivos** de Holyrics que exista la carpeta `yt_projection` con `yt_helper.bat` y `yt_helper.py`.
- **"No tiene permiso de ejecución"**: Agrega `yt_projection/yt_helper.bat` en `Archivos permitidos` dentro de la configuración avanzada de JavaScript.
- **Error de YouTube al descargar**: Actualiza `yt-dlp` a la última versión ejecutando `pip install -U yt-dlp`.
>>>>>>> master
