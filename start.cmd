@echo off
cd /d "%~dp0"
set "PORT=4321"
set "HOST=127.0.0.1"
set "RUNNER="
where bun >nul 2>nul && set "RUNNER=bun"
if not defined RUNNER if defined FREEBUFF_BUN set "RUNNER=%FREEBUFF_BUN%"
if not defined RUNNER if exist "%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe" set "RUNNER=%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe"
if not defined RUNNER (
  echo Bun was not found. Install Bun from https://bun.sh and run this file again.
  pause
  exit /b 1
)
echo.
echo   First Hour is starting at http://127.0.0.1:4321
echo   Keep this window open while you use the site. Press Ctrl+C to stop.
echo.
start "" http://127.0.0.1:4321
"%RUNNER%" run server.ts
pause
