@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
title FALCON STUDIO - backend local
cd /d "%~dp0"

echo.
echo   ============================================
echo    F A L C O N   S T U D I O  -  backend
echo   ============================================
echo.

rem ---- Python -------------------------------------------------------------
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY (
  where py >nul 2>nul && set "PY=py -3"
)
if not defined PY (
  echo   [ERREUR] Python 3.10+ introuvable dans le PATH.
  echo            Installez Python puis relancez ce fichier.
  echo.
  pause
  exit /b 1
)

rem ---- FFmpeg -------------------------------------------------------------
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo   [ERREUR] ffmpeg introuvable dans le PATH.
  echo            Installez FFmpeg  https://ffmpeg.org  puis relancez.
  echo.
  pause
  exit /b 1
)
where ffprobe >nul 2>nul
if errorlevel 1 (
  echo   [ERREUR] ffprobe introuvable dans le PATH.
  echo.
  pause
  exit /b 1
)

rem ---- Environnement virtuel --------------------------------------------
if not exist ".venv\Scripts\python.exe" (
  echo   creation de l'environnement virtuel...
  %PY% -m venv .venv
  if errorlevel 1 (
    echo   [ERREUR] echec de la creation du venv.
    pause
    exit /b 1
  )
)
set "PYBIN=%~dp0.venv\Scripts\python.exe"

echo   dependances...
"%PYBIN%" -m pip install --upgrade pip -q
"%PYBIN%" -m pip install -r requirements.txt -q
if errorlevel 1 (
  echo   [ERREUR] echec de l'installation des dependances.
  pause
  exit /b 1
)

echo.
echo   ------------------------------------------------
echo    backend  :  http://127.0.0.1:8000
echo    ComfyUI  :  http://127.0.0.1:8188   (modifiable via COMFYUI_URL)
echo    dossier  :  workflows\  outputs\  temp\
echo   ------------------------------------------------
echo.

rem ---- Page de statut dans le navigateur ---------------------------------
start "" "http://127.0.0.1:8000/"

rem ---- Serveur (arguments en plus possibles : --reload ...) ---------------
"%PYBIN%" -m uvicorn server:app --host 127.0.0.1 --port 8000 --log-level info %*

echo.
echo   Serveur arrete.
pause
exit /b 0
