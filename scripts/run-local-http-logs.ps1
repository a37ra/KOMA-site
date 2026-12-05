$Host.UI.RawUI.WindowTitle = "KOMA Local Server - HTTP Requests & Headers"
Set-Location "d:\KOMA"
$env:KOMA_LOG_HTTP = "1"
$env:RUST_LOG = "koma_server=debug,koma_media=info,tower_http=debug"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  KOMA Local Server (http://localhost:3000)" -ForegroundColor Cyan
Write-Host "  KOMA_LOG_HTTP=1  |  Live HTTP Requests, Status & Headers" -ForegroundColor Gray
Write-Host "============================================================" -ForegroundColor Cyan

.\target\debug\koma-server.exe
