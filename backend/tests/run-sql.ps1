param([string]$PgBin = (Join-Path $env:LOCALAPPDATA 'MirandaAI-QA/postgresql-17.12/pgsql/bin'), [int]$Port = 55439)
$ErrorActionPreference = 'Stop'
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('miranda-sql-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
$cluster = Join-Path $testRoot 'data'
& (Join-Path $PgBin 'initdb.exe') -D $cluster -U postgres -A trust --no-locale --encoding=UTF8 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
try {
  $startArgs = @('-D', $cluster, '-l', (Join-Path $testRoot 'postgres.log'), '-o', "-h 127.0.0.1 -p $Port", '-w', 'start') | ForEach-Object { '"' + $_ + '"' }
  $serverProcess = Start-Process -FilePath (Join-Path $PgBin 'pg_ctl.exe') -ArgumentList $startArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $testRoot 'start.out') -RedirectStandardError (Join-Path $testRoot 'start.err')
  $null = $serverProcess.Handle
  $serverProcess.WaitForExit()
  if ($serverProcess.ExitCode -ne 0) { throw 'local server failed' }
  $psql = Join-Path $PgBin 'psql.exe'
  $arguments = @('-h','127.0.0.1','-p',"$Port",'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1')
  & $psql @arguments -f (Join-Path $PSScriptRoot 'bootstrap.sql')
  if ($LASTEXITCODE -ne 0) { throw 'bootstrap failed' }
  Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot '../supabase/migrations') -Filter '*.sql' | Sort-Object Name | ForEach-Object {
    & $psql @arguments -f $_.FullName
    if ($LASTEXITCODE -ne 0) { throw ('migration failed: ' + $_.Name) }
  }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'draft-contract.sql')
  if ($LASTEXITCODE -ne 0) { throw 'contract tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'project-types.sql')
  if ($LASTEXITCODE -ne 0) { throw 'project type tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'plan-zones.sql')
  if ($LASTEXITCODE -ne 0) { throw 'plan zone tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'plan-views.sql')
  if ($LASTEXITCODE -ne 0) { throw 'plan view tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'builder-units.sql')
  if ($LASTEXITCODE -ne 0) { throw 'builder unit tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'price-contract.sql')
  if ($LASTEXITCODE -ne 0) { throw 'price tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'room-configuration.sql')
  if ($LASTEXITCODE -ne 0) { throw 'room configuration tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'private-drafts.sql')
  if ($LASTEXITCODE -ne 0) { throw 'private draft tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'user-roles.sql')
  if ($LASTEXITCODE -ne 0) { throw 'user role tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'user-management.sql')
  if ($LASTEXITCODE -ne 0) { throw 'user management tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'quotations.sql')
  if ($LASTEXITCODE -ne 0) { throw 'quotation tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'catalog-search.sql')
  if ($LASTEXITCODE -ne 0) { throw 'catalog search tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'admin-catalog.sql')
  if ($LASTEXITCODE -ne 0) { throw 'admin catalog tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'catalog-price-editor.sql')
  if ($LASTEXITCODE -ne 0) { throw 'catalog price editor tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'base-finish-prices.sql')
  if ($LASTEXITCODE -ne 0) { throw 'base finish price tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'catalog-references.sql')
  if ($LASTEXITCODE -ne 0) { throw 'catalog reference tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'rate-limits.sql')
  if ($LASTEXITCODE -ne 0) { throw 'rate limit tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'render-queue.sql')
  if ($LASTEXITCODE -ne 0) { throw 'render queue tests failed' }
  & $psql @arguments -f (Join-Path $PSScriptRoot 'room-renders.sql')
  if ($LASTEXITCODE -ne 0) { throw 'room render tests failed' }
  $clients = @()
  $loadClock = [Diagnostics.Stopwatch]::StartNew()
  for ($i=1; $i -le 15; $i++) {
    $actor = '40000000-0000-4000-8000-' + $i.ToString('D12')
    $clientArgs = ($arguments + @('-v', "actor=$actor", '-f', (Join-Path $PSScriptRoot 'concurrency.sql'))) | ForEach-Object { '"' + $_ + '"' }
    $process = Start-Process -FilePath $psql -ArgumentList $clientArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $testRoot "client-$i.out") -RedirectStandardError (Join-Path $testRoot "client-$i.err")
    $null = $process.Handle
    $clients += $process
  }
  foreach ($process in $clients) { $process.WaitForExit(); if ($process.ExitCode -ne 0) { throw 'Concurrent client failed; inspect retained logs' } }
  $loadClock.Stop()
  Write-Output ("PASS: 15 parallel SQL clients, 150 projects + visits + updates + CAS checks; elapsed " + $loadClock.ElapsedMilliseconds + " ms (local, includes process startup).")
  Write-Output 'PASS: isolated PostgreSQL contract tests (not Supabase Auth/Data API).'
} finally {
  & (Join-Path $PgBin 'pg_ctl.exe') -D $cluster -m fast -w stop | Out-Null
  Write-Output "Stopped local test cluster. Files retained at $testRoot"
}
