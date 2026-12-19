# Setup for the 24/7 PC collector when it runs from a git clone of the repo (docs/collector.md).
# (collector\setup.ps1 is for the unzipped package layout; use this one for a clone.)
# Right-click PowerShell > Run as administrator, then, from the repo folder:
#   powershell -ExecutionPolicy Bypass -File .\scripts\setup-collector-clone.ps1
# Add -CheckOnly to only check the prerequisites (no install, no task, no test pass; no administrator needed).
param([switch]$CheckOnly)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

if (-not $CheckOnly) {
  $identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw "Run this from PowerShell opened with 'Run as administrator'." }
}
if (-not (Test-Path ".git")) { throw "$repo is not a git clone. For the unzipped package use collector\setup.ps1 instead." }

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
$python = (Get-Command python -ErrorAction SilentlyContinue).Source
$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js is not on PATH. Install Node 22 LTS, reopen PowerShell, and run setup again." }
if (-not $python -or $python -like "*WindowsApps*") { throw "Python is not installed (or only the Microsoft Store shortcut exists). Install Python 3 from python.org with 'Add python.exe to PATH' ticked." }
if (-not $git) { throw "Git is not on PATH. The collector's assignment inbox needs it (git fetch)." }
if (-not (Test-Path ".env.local")) { throw "Copy .env.local from the dev PC into $repo first (it is not in git)." }
Write-Host "node:   $node"
Write-Host "python: $python"
Write-Host "git:    $git"
if ($CheckOnly) { Write-Host "Prerequisites look fine. (-CheckOnly: nothing was installed or registered.)"; return }

Write-Host "Installing Node packages..."
npm ci --omit=dev --no-audit --no-fund
if ($LASTEXITCODE) { throw "npm ci failed." }
Write-Host "Installing Python packages..."
& $python -m pip install --quiet -r python\requirements.txt
if ($LASTEXITCODE) { throw "pip install failed." }

# The scheduled task may not see the same PATH, so pin node, python and git (the inbox job runs git).
$gitDir = Split-Path -Parent $git
"@echo off`r`nset `"NODE_EXE=$node`"`r`nset `"PYTHON=$python`"`r`nset `"PATH=$gitDir;%PATH%`"`r`n" | Set-Content -Encoding ascii scripts\paths.cmd

Write-Host "Test run (one pass)..."
$env:PYTHON = $python
& $node scripts\collector.mjs --once
if ($LASTEXITCODE) { throw "Test run failed; fix the error above before registering the task." }

Write-Host "Registering the 'FFI Collector' startup task..."
Stop-ScheduledTask -TaskName "FFI Collector" -ErrorAction SilentlyContinue
$action = New-ScheduledTaskAction -Execute "$repo\scripts\run-collector.cmd" -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType S4U
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "FFI Collector" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
# A restarted task leaves the old node process running; stop collectors started from this folder before starting fresh.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*collector.mjs*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-ScheduledTask -TaskName "FFI Collector"

Write-Host "Keeping the PC awake on AC power..."
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Write-Host ""
Write-Host "Done. The collector is running from $repo and will start automatically at boot."
Write-Host "You should get a 'Collector started' push on your phone within a minute."
Write-Host "Log: $repo\logs\collector.log"
