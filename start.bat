@echo off
cd /d "%~dp0"
where python >nul 2>nul
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
  "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" server.py --open
) else (
  python server.py --open
)
pause

