@echo off
title JoeTube Karaoke - deja esta ventana abierta
start "" http://localhost:8097
py -m http.server 8097 --bind 127.0.0.1 --directory "%~dp0."
pause
