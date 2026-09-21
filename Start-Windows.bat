@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo.
  echo ChromaSheet needs to be built once before offline use.
  echo Ask whoever set this up to run: npm run build
  echo.
  pause
  exit /b 1
)

where py >nul 2>nul
if %ERRORLEVEL%==0 (
  start "" http://127.0.0.1:4521/
  py -m http.server 4521 --directory dist
  goto :eof
)

where python >nul 2>nul
if %ERRORLEVEL%==0 (
  start "" http://127.0.0.1:4521/
  python -m http.server 4521 --directory dist
  goto :eof
)

where npx >nul 2>nul
if %ERRORLEVEL%==0 (
  start "" http://127.0.0.1:4521/
  npx --yes serve dist -l 4521
  goto :eof
)

echo.
echo Could not find Python or Node to start the app.
echo Easiest option: open the hosted ChromaSheet link in Chrome instead.
echo.
pause
