# Windows helper: start the server hidden (if needed) and open Lotlworks in a Chrome app window.
# Chrome opens only once the factory answers (a --app window has no address bar to reload a "can't be reached" page).
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$port = if ($env:FACTORY_PORT) { $env:FACTORY_PORT } else { 8795 }
$url = "http://127.0.0.1:$port"

# True only when the factory itself answers on the port (something else listening there does not count).
function Test-Factory {
  try {
    $r = Invoke-WebRequest "$url/api/state" -UseBasicParsing -TimeoutSec 1
    return ($r.Content | ConvertFrom-Json).PSObject.Properties.Name -contains 'jobs'
  } catch { return $false }
}

# True when the launcher holds the port after a crash (bin/lotlworks.js): its page says why, and opens the factory by itself.
function Test-Waiting {
  try { $null = Invoke-WebRequest "$url/" -UseBasicParsing -TimeoutSec 2; return $false } catch { return "$($_.Exception.Response.Headers)" -match 'x-lotlworks-waiting' }
}

if (-not (Test-Factory)) {
  $listening = $false
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', [int]$port); $listening = $c.Connected; $c.Close() } catch { }
  if ($listening) {
    if (-not (Test-Waiting) -and -not (Test-Factory)) { # (asked again: it may have come up just now)
      Add-Type -AssemblyName PresentationFramework
      [System.Windows.MessageBox]::Show("Port $port is in use by another program, so Lotlworks could not start. Close that program or set FACTORY_PORT to another port.", 'Lotlworks') | Out-Null
      exit 1
    }
  } else {
    # (the launcher stays: it starts the server again when that fails)
    Start-Process node -ArgumentList 'bin/lotlworks.js', '--no-open' -WorkingDirectory $root -WindowStyle Hidden
    $deadline = (Get-Date).AddSeconds(15)
    while (-not (Test-Factory)) {
      if ((Get-Date) -gt $deadline) {
        if (Test-Waiting) { break }
        Add-Type -AssemblyName PresentationFramework
        [System.Windows.MessageBox]::Show("Lotlworks did not start within 15 seconds. Try 'npm start' in $root to see why.", 'Lotlworks') | Out-Null
        exit 1
      }
      Start-Sleep -Milliseconds 250
    }
  }
}
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe","${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe","$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) { Start-Process $chrome "--app=$url" } else { Start-Process $url }
