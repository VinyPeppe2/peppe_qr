@echo off
chcp 65001 >nul
title Leitor QR - Peppe (local)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao esta instalado. Instale em https://nodejs.org e rode de novo.
  pause
  exit /b 1
)
node servir.js
pause
