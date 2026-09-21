@echo off
setlocal EnableExtensions
cd /d "%~dp0"

title ChromaSheet
echo.
echo  ChromaSheet
echo  -----------
echo.

if not exist "dist\index.html" (
  echo  The app files are missing ^(dist\index.html^).
  echo  Re-download the ChromaSheet zip, or ask the sender to run: npm run package
  echo.
  pause
  exit /b 1
)

REM Prefer PowerShell ^(built into Windows^) — no Python/Node required.
where powershell >nul 2>nul
if %ERRORLEVEL%==0 (
  echo  Starting local server on http://127.0.0.1:4521/
  echo  Leave this window open while you use ChromaSheet.
  echo  Close it ^(or press Ctrl+C^) when you are done.
  echo.
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\static-server.ps1" -Port 4521 -Root "%~dp0dist"
  goto :eof
)

where py >nul 2>nul
if %ERRORLEVEL%==0 (
  start "" http://127.0.0.1:4521/
  echo  Starting with Python…
  py -m http.server 4521 --directory dist
  goto :eof
)

where python >nul 2>nul
if %ERRORLEVEL%==0 (
  start "" http://127.0.0.1:4521/
  echo  Starting with Python…
  python -m http.server 4521 --directory dist
  goto :eof
)

echo  Could not start: PowerShell and Python were not found.
echo  Install Python from https://www.python.org/downloads/ ^(check "Add to PATH"^)
echo  or open the hosted ChromaSheet link in Chrome instead.
echo.
pause
exit /b 1
