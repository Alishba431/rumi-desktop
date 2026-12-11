# Run one scripts/e2e.js phase on Windows WITHOUT admin rights.
#
# A GitHub Windows runner runs everything as a full administrator, and Postgres
# refuses to start like that. A person opening Rumi from the Start menu gets a
# token with the Administrators group switched off, so the test does the same:
# runas /trustlevel:0x20000 (Windows' "Basic User").
#
# runas starts the command in a new process and returns at once, so the phase
# writes its output and exit code to files, and this script waits for them.
#
#   pwsh scripts/e2e-limited.ps1 -Phase fresh      (needs $env:APP)

param([Parameter(Mandatory)][string]$Phase)

$ErrorActionPreference = 'Stop'
$here = (Get-Location).Path
$node = (Get-Command node).Source
$log = Join-Path $here "e2e-$Phase.log"
$exit = Join-Path $here "e2e-$Phase.exit"
$cmd = Join-Path $here "e2e-$Phase.cmd"

Remove-Item $log, $exit -ErrorAction SilentlyContinue
$lines = @(
  '@echo off',
  "cd /d `"$here`"",
  "set E2E_SHOTS=$env:E2E_SHOTS",
  "`"$node`" scripts\e2e.js `"$env:APP`" $Phase > `"$log`" 2>&1",
  "echo %errorlevel% > `"$exit`""
)
Set-Content -Path $cmd -Value $lines -Encoding ascii

runas /trustlevel:0x20000 "`"$cmd`""

$end = (Get-Date).AddMinutes(20)
while (-not (Test-Path $exit) -and (Get-Date) -lt $end) { Start-Sleep -Seconds 5 }
if (Test-Path $log) { Get-Content $log }
if (-not (Test-Path $exit)) { throw "$Phase did not finish in 20 minutes" }
$code = [int]((Get-Content $exit) -join '').Trim()
if ($code -ne 0) { throw "$Phase failed (exit $code)" }
