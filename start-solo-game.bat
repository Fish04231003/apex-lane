@echo off
chcp 65001 >nul
title APEX LANE - Start Game
cd /d "%~dp0"

netstat -ano | findstr /R ":8787 .*LISTENING" >nul
if errorlevel 1 (
  start "APEX LANE - WS Server" /min cmd /k "npm.cmd run server"
)

netstat -ano | findstr /R ":5173 .*LISTENING" >nul
if errorlevel 1 (
  start "APEX LANE - Game Server" /min cmd /k "npm.cmd run dev"
  timeout /t 3 /nobreak >nul
)

start "" "http://localhost:5173/"
