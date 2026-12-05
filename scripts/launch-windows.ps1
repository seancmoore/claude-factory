# Windows helper: start the server hidden (if needed) and open Claude Factory in a Chrome app window.
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$up = Test-NetConnection 127.0.0.1 -Port 8795 -WarningAction SilentlyContinue -InformationLevel Quiet
if (-not $up) {
  Start-Process node -ArgumentList 'server/index.js' -WorkingDirectory $root -WindowStyle Hidden
  Start-Sleep -Seconds 2
}
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe","${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe","$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) { Start-Process $chrome "--app=http://127.0.0.1:8795" } else { Start-Process "http://127.0.0.1:8795" }
