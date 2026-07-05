@echo off
title TasaVzla
cd /d "%~dp0"
echo Iniciando TasaVzla...
start "" http://localhost:3000
node --use-system-ca server.js
pause
