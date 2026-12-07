param(
    [string]$HolyricsPath = ""
)

$ErrorActionPreference = "Stop"

Write-Host "=== Instalador de YouTube Projection para Holyrics ===" -ForegroundColor Cyan

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$helperSrcDir = Join-Path $scriptDir "helper"
$batSrc = Join-Path $helperSrcDir "yt_helper.bat"
$pySrc = Join-Path $helperSrcDir "yt_helper.py"

if (-not (Test-Path $batSrc) -or -not (Test-Path $pySrc)) {
    Write-Error "No se encontraron helper\yt_helper.bat y helper\yt_helper.py en $scriptDir"
    exit 1
}

function Find-HolyricsMediaRoot {
    param([string]$ExplicitPath)

    if ($ExplicitPath) {
        $candidates = @(
            $ExplicitPath,
            (Join-Path $ExplicitPath "Holyrics")
        )
        foreach ($c in $candidates) {
            $mediaDir = Join-Path $c "files\media"
            if (Test-Path $mediaDir) {
                return $mediaDir
            }
        }
        return $null
    }

    $defaults = @(
        "C:\Holyrics\Holyrics",
        "C:\Holyrics",
        "$env:USERPROFILE\Holyrics\Holyrics",
        "$env:USERPROFILE\Holyrics",
        "$env:LOCALAPPDATA\Holyrics\Holyrics",
        "$env:LOCALAPPDATA\Holyrics"
    )
    foreach ($d in $defaults) {
        $mediaDir = Join-Path $d "files\media"
        if (Test-Path $mediaDir) {
            return $mediaDir
        }
    }
    return $null
}

$mediaRoot = Find-HolyricsMediaRoot -ExplicitPath $HolyricsPath
if (-not $mediaRoot) {
    Write-Error "No se pudo detectar la carpeta 'files\media' de Holyrics. Ejecuta con: .\install.ps1 -HolyricsPath 'C:\Ruta\A\Holyrics'"
    exit 1
}

$targetHelperDir = Join-Path $mediaRoot "file\yt_projection"
$targetVideoDir = Join-Path $mediaRoot "video\YouTube"

New-Item -ItemType Directory -Path $targetHelperDir -Force | Out-Null
New-Item -ItemType Directory -Path $targetVideoDir -Force | Out-Null

Copy-Item -Path $batSrc -Destination (Join-Path $targetHelperDir "yt_helper.bat") -Force
Copy-Item -Path $pySrc -Destination (Join-Path $targetHelperDir "yt_helper.py") -Force

Write-Host "[OK] Helper copiado en: $targetHelperDir" -ForegroundColor Green
Write-Host "[OK] Carpeta de videos lista: $targetVideoDir" -ForegroundColor Green

Write-Host "`nComprobando dependencias del sistema:" -ForegroundColor Cyan
$tools = @(
    @{ Name = "python"; Label = "Python 3" },
    @{ Name = "yt-dlp"; Label = "yt-dlp" },
    @{ Name = "ffmpeg"; Label = "ffmpeg" }
)

$missing = @()
foreach ($t in $tools) {
    $cmd = Get-Command $t.Name -ErrorAction SilentlyContinue
    if ($cmd) {
        Write-Host "  [OK] $($t.Label): $($cmd.Source)" -ForegroundColor Green
    } else {
        Write-Host "  [FALTA] $($t.Label) no encontrado en PATH" -ForegroundColor Yellow
        $missing += $t.Label
    }
}

if ($missing.Count -gt 0) {
    Write-Host "`nInstala las dependencias faltantes antes de usar el plugin:" -ForegroundColor Yellow
    Write-Host "  pip install -U yt-dlp"
    Write-Host "  winget install Gyan.FFmpeg"
}

Write-Host "`n=== Siguientes pasos dentro de Holyrics ===" -ForegroundColor Cyan
Write-Host "1. Abre Holyrics > Archivo > Configuraciones > Avanzado > JavaScript > Módulos."
Write-Host "2. Haz clic en '+ Nuevo' (o Agregar), pega el contenido de 'yt_projection.js' y activa el módulo."
Write-Host "3. Habilita el permiso de ejecución del helper en:"
Write-Host "   Archivo > Configuraciones > Avanzado > JavaScript > Configuraciones > Archivos permitidos"
Write-Host "   Agrega: yt_projection/yt_helper.bat"
Write-Host "   (o agrega la extensión 'bat' si lo prefieres)."
Write-Host "4. En el panel de Módulos de la ventana principal ya verás los botones:"
Write-Host "   - Buscar en YouTube"
Write-Host "   - Reproducir URL"
Write-Host "   - Videos guardados"
Write-Host "   - Limpiar caché"
