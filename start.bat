@echo off
cd /d "%~dp0"
python 00_tools\build.py
start "" "http://localhost:8000/home.html"
python -m http.server 8000
