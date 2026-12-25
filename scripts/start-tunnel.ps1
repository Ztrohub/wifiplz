# Builds the client, starts the API (serves the built app and the API on port 4000),
# and opens a public Cloudflare quick tunnel in Docker that restarts automatically.
# Requires Docker Desktop to be running. Stop everything with scripts\stop-tunnel.ps1
$root = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $root 'scripts\logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

# 1. Build the client (current code)
Push-Location (Join-Path $root 'client')
cmd.exe /c 'npx vite build' | Out-File -FilePath (Join-Path $logs 'build.log') -Encoding utf8
Pop-Location

# 2. API on port 4000, serving client/dist
Start-Process -FilePath 'node' -ArgumentList 'src/index.js' -WorkingDirectory (Join-Path $root 'server') -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $logs 'api.log') -RedirectStandardError (Join-Path $logs 'api.err.log')
Start-Sleep -Seconds 5

# 3. Cloudflare tunnel in Docker (restarts automatically if it stops)
docker rm -f wifiplz-tunnel 2>$null | Out-Null
docker run -d --name wifiplz-tunnel --restart unless-stopped --add-host=host.docker.internal:host-gateway `
  cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://host.docker.internal:4000 | Out-Null

Start-Sleep -Seconds 15
$url = docker logs wifiplz-tunnel 2>&1 | Select-String -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1 | ForEach-Object { $_.Matches[0].Value }
if ($url) { Write-Output "Tunnel is up: $url" } else { Write-Output 'Tunnel did not report a URL yet. Check: docker logs wifiplz-tunnel' }
