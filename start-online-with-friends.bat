@echo off
chcp 65001 >nul
title APEX LANE - Online Multiplayer Launcher
cd /d "%~dp0"

echo ========================================================
echo   APEX LANE - 1-Click Online Multiplayer Launcher
echo ========================================================
echo.

netstat -ano | findstr /R ":8787 .*LISTENING" >nul
if errorlevel 1 (
  echo [1/3] Starting Multiplayer WebSocket Server ^(Port 8787^)...
  start "APEX LANE - WS Server" /min cmd /k "npm.cmd run server"
) else (
  echo [1/3] Multiplayer WebSocket Server ^(Port 8787^) is ALREADY running!
)

netstat -ano | findstr /R ":5173 .*LISTENING" >nul
if errorlevel 1 (
  echo [2/3] Starting Game Server ^(Port 5173^)...
  start "APEX LANE - Game Server" /min cmd /k "npm.cmd run dev"
  timeout /t 3 /nobreak >nul
) else (
  echo [2/3] Game Server ^(Port 5173^) is ALREADY running!
)

echo.
echo Opening your game in browser: http://localhost:5173/
start "" "http://localhost:5173/"

echo.
echo [3/3] Opening FREE Public URL for your friends ^(No login required!^)
echo.
echo   ^>^>^> Look below for: https://xxxxx.trycloudflare.com ^<^<^<
echo   ^>^>^> Send THAT https://...trycloudflare.com URL + 4-char Room Code to your friend! ^<^<^<
echo   ^>^>^> Keep this window open while playing; close it to shut down the public link. ^<^<^<
echo ========================================================
echo.

if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" (
  "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://localhost:5173
) else if exist "C:\Program Files\cloudflared\cloudflared.exe" (
  "C:\Program Files\cloudflared\cloudflared.exe" tunnel --url http://localhost:5173
) else (
  cloudflared tunnel --url http://localhost:5173
)

pause
