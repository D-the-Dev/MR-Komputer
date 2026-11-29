@echo off
title MR-Komputer - Mending Rakit Komputer
echo ============================================
echo   MR-Komputer - Starting All Services
echo ============================================
echo.

:: Start Backend (FastAPI) di background
echo [1/2] Starting Backend (FastAPI) on port 8000...
start "MR-Komputer Backend" cmd /k "cd /d f:\Coding\MR-Komputer\backend && python -m uvicorn main:app --reload --port 8000"

:: Tunggu backend siap
timeout /t 3 /nobreak >nul

:: Start Frontend (Vite) di background  
echo [2/2] Starting Frontend (Vite) on port 5173...
start "MR-Komputer Frontend" cmd /k "cd /d f:\Coding\MR-Komputer\frontend && npx vite --port 5173"

:: Tunggu frontend siap
timeout /t 3 /nobreak >nul

echo.
echo ============================================
echo   Kedua server sudah berjalan!
echo.
echo   Frontend : http://localhost:5173
echo   Backend  : http://localhost:8000
echo   API Docs : http://localhost:8000/docs
echo.
echo   Admin Login: admin / admin123
echo ============================================
echo.
echo Tekan tombol apa saja untuk membuka browser...
pause >nul
start http://localhost:5173
