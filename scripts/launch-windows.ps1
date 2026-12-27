# Windows helper: start the server hidden (if needed) and open Claude Factory in a Chrome app window.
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

if (-not (Test-Factory)) {
  $listening = $false
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', [int]$port); $listening = $c.Connected; $c.Close() } catch { }
  if ($listening) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show("Port $port is in use by another program, so Claude Factory could not start. Close that program or set FACTORY_PORT to another port.", 'Claude Factory') | Out-Null
    exit 1
  }
  # (the launcher stays: it starts the server again when that fails)
  Start-Process node -ArgumentList 'bin/claude-factory.js', '--no-open' -WorkingDirectory $root -WindowStyle Hidden
  $deadline = (Get-Date).AddSeconds(15)
  while (-not (Test-Factory)) {
    if ((Get-Date) -gt $deadline) {
      Add-Type -AssemblyName PresentationFramework
      [System.Windows.MessageBox]::Show("Claude Factory did not start within 15 seconds. Try 'npm start' in $root to see why.", 'Claude Factory') | Out-Null
      exit 1
    }
    Start-Sleep -Milliseconds 250
  }
}
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe","${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe","$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) { Start-Process $chrome "--app=$url" } else { Start-Process $url }
