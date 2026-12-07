@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

where python >nul 2>nul
if %ERRORLEVEL%==0 (
    python "%~dp0yt_helper.py" %*
    exit /b %ERRORLEVEL%
)

where py >nul 2>nul
if %ERRORLEVEL%==0 (
    py -3 "%~dp0yt_helper.py" %*
    exit /b %ERRORLEVEL%
)

echo RESULT:{"ok":false,"error":"Python 3 no esta instalado o no esta en el PATH."}
exit /b 1
