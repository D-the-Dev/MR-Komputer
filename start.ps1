# MR-Komputer - Multi-Service Starter (PowerShell)
# Otomatis bypass execution policy lokal dan jalankan Backend + Frontend

$Host.UI.RawUI.WindowTitle = "MR-Komputer - Starter"
Clear-Host

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "   MR-Komputer - Starting All Services     " -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

$rootPath = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $rootPath) { $rootPath = "f:\Coding\MR-Komputer" }

$backendPath = Join-Path $rootPath "backend"
$frontendPath = Join-Path $rootPath "frontend"

# 1. Start Backend FastAPI
Write-Host "[1/2] Menjalankan Backend FastAPI di port 8000..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$backendPath'; Write-Host '=== BACKEND FASTAPI (Port 8000) ===' -ForegroundColor Green; python -m uvicorn main:app --reload --port 8000"

Start-Sleep -Seconds 2

# 2. Start Frontend Vite (Menggunakan npx.cmd agar kebal dari policy script PowerShell)
Write-Host "[2/2] Menjalankan Frontend Vite di port 5173..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$frontendPath'; Write-Host '=== FRONTEND REACT (Port 5173) ===' -ForegroundColor Cyan; cmd.exe /c npx vite --port 5173"

Start-Sleep -Seconds 2

Write-Host ""
Write-Host "============================================" -ForegroundColor Green
Write-Host "   Kedua Server Berhasil Dijalankan!        " -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Green
Write-Host "   Frontend : http://localhost:5173" -ForegroundColor White
Write-Host "   Backend  : http://localhost:8000" -ForegroundColor White
Write-Host "   API Docs : http://localhost:8000/docs" -ForegroundColor Gray
Write-Host ""
Write-Host "   Admin Login: admin / admin123" -ForegroundColor Magenta
Write-Host "============================================" -ForegroundColor Green
Write-Host ""

$open = Read-Host "Buka aplikasi di browser sekarang? (Y/n)"
if ($open -eq "" -or $open -match "^[yY]") {
    Start-Process "http://localhost:5173"
}
