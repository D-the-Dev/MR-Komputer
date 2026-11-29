# Matikan proses yang mendengarkan di Port 8000 (Backend) dan 5173 (Frontend)
Write-Host "Menghentikan service MR-Komputer..." -ForegroundColor Yellow

$ports = @(8000, 5173)
foreach ($port in $ports) {
    $connections = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($connections) {
        foreach ($conn in $connections) {
            $procId = $conn.OwningProcess
            if ($procId -gt 0) {
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
                Write-Host "Port $port (PID: $procId) berhasil dihentikan." -ForegroundColor Green
            }
        }
    } else {
        Write-Host "Port $port tidak sedang aktif." -ForegroundColor Gray
    }
}

Write-Host "Semua server MR-Komputer telah dinonaktifkan." -ForegroundColor Cyan
