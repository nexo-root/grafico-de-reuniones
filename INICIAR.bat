@echo off
title Grafico de reuniones - no cerrar durante la reunion
cd /d "%~dp0"
py -3.11 guardian.py --abrir
timeout /t 4 >nul
