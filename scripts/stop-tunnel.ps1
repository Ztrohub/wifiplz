# Stops the API, the dev client, the tunnel container and any old localtunnel processes.
foreach ($p in 4000, 5173, 5174) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'tunnel-watch|lt\.js|lt --port' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
docker rm -f wifiplz-tunnel 2>$null | Out-Null
Write-Output 'Stopped the API, dev client, old tunnel processes and the Docker tunnel.'
