@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto :missing
where npm >nul 2>nul
if errorlevel 1 goto :missing
if not exist node_modules (
  call npm ci
  if errorlevel 1 goto :failed
)
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 4386 -State Listen -ErrorAction SilentlyContinue) { exit 1 }"
if errorlevel 1 (
  echo Port 4386 is already in use. Close that service and try again.
  goto :failed
)
start "NACRE local server" /min cmd /k "cd /d ""%~dp0"" && npm run dev"
for /l %%i in (1,1,30) do (
  powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:4386/api/health; $page=Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:4386; if ($r.StatusCode -eq 200 -and $page.StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
  if not errorlevel 1 goto :ready
  ping -n 2 127.0.0.1 >nul
)
echo Server did not become ready. Check the NACRE local server window.
goto :failed
:ready
if /i not "%~1"=="--no-open" start "" http://127.0.0.1:4386
exit /b 0
:missing
echo Install Node.js 24 from https://nodejs.org/ then try again.
:failed
pause
exit /b 1
