@echo off
setlocal
cd /d "%~dp0"
set "MATCH_PORT=4174"
set "MATCH_HOST=127.0.0.1"
set "MATCH_SHEETS_URL="
set "MATCH_SHEETS_KEY="
if /i "%~1"=="--lan" (
  if "%~2"=="" goto lanUsage
  set "MATCH_HOST=%~2"
  set "MATCH_PORT=4175"
)
set "MATCH_URL=http://127.0.0.1:%MATCH_PORT%"
if /i "%~1"=="--lan" set "MATCH_URL=http://%MATCH_HOST%:%MATCH_PORT%"
curl.exe -fsS --max-time 2 "%MATCH_URL%/api/rooms" 2>nul | findstr /c:"siege" >nul
if not errorlevel 1 goto open
set "MATCH_NODE=node.exe"
where node.exe >nul 2>nul
if errorlevel 1 set "MATCH_NODE=%TEMP%\sharotank-node22\node-v22.22.0-win-x64\node.exe"
"%MATCH_NODE%" --version >nul 2>nul
if errorlevel 1 goto missing
if not exist dist\index.html goto missing
if not exist node_modules\ws\package.json goto missing
start "Sharotank local server" /min "%MATCH_NODE%" server\matches.mjs
for /l %%n in (1,1,12) do (
  curl.exe -fsS --max-time 1 "%MATCH_URL%/api/rooms" 2>nul | findstr /c:"siege" >nul && goto open
  timeout /t 1 /nobreak >nul
)
echo Could not start the match server at %MATCH_URL%.
if /i "%~1"=="--lan" echo Check the PC's IPv4 address, VPN settings and Windows Firewall for TCP port %MATCH_PORT%.
pause
exit /b 1
:missing
echo Node.js 22, npm ci and npm run build are required. See README.md.
pause
exit /b 1
:open
echo Open %MATCH_URL%/ on both devices and choose the same room in the network battles menu.
start "" "%MATCH_URL%/"
exit /b 0
:lanUsage
echo Usage: play-local.cmd --lan YOUR_PC_WIFI_IPV4
exit /b 1
