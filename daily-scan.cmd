@echo off
rem Daily scheduled scan for First Hour. Runs one full scan and writes the log to data\daily-scan.log.
cd /d "%~dp0"
set "RUNNER="
where bun >nul 2>nul && set "RUNNER=bun"
if not defined RUNNER if defined FREEBUFF_BUN set "RUNNER=%FREEBUFF_BUN%"
if not defined RUNNER if exist "%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe" set "RUNNER=%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe"
if not defined RUNNER exit /b 1
if not exist data mkdir data
echo [%DATE% %TIME%] daily scan start >> data\daily-scan.log
"%RUNNER%" run src/cli-scan.ts >> data\daily-scan.log 2>&1
echo [%DATE% %TIME%] daily scan end (exit %ERRORLEVEL%) >> data\daily-scan.log
