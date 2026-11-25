@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias de Angular...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm run build
if errorlevel 1 (
  pause
  exit /b 1
)
echo Compilacion terminada. Revisa dist\nullpointer-pos-web.
pause
