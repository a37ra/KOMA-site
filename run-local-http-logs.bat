@echo off
chcp 65001 >nul
title KOMA Local Server - HTTP Requests and Headers
cd /d "%~dp0"
set KOMA_LOG_HTTP=1
set RUST_LOG=koma_server=debug,koma_media=info,tower_http=debug

echo ============================================================
echo   KOMA Local Server: http://localhost:3000
echo   Live HTTP requests, status and headers
echo   Close this window or press Ctrl+C to stop the server
echo ============================================================

if exist "target\debug\koma-server.exe" (
  "target\debug\koma-server.exe"
) else (
  echo koma-server.exe not found. Run: cargo build -p koma-server
)
echo.
echo Server stopped.
pause
