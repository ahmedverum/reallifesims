@echo off
rem Double-click this on Windows: starts the helper and opens the page.
cd /d "%~dp0"
if exist .venv\Scripts\python.exe (.venv\Scripts\python.exe helper\start.py %*) else (py helper\start.py %*)
