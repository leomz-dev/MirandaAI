param([string]$PgBin = (Join-Path $env:LOCALAPPDATA 'MirandaAI-QA/postgresql-17.12/pgsql/bin'), [int]$Port = 55439)
$ErrorActionPreference = 'Stop'
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('miranda-sql-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null
$cluster = Join-Path $testRoot 'data'
& (Join-Path $PgBin 'initdb.exe') -D $cluster -U postgres -A trust --no-locale --encoding=UTF8 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
try {
  $startArgs = @('-D', $cluster, '-l', (Join-Path $testRoot 'postgres.log'), '-o', "`"-h 127.0.0.1 -p $Port`"", '-w', 'start')
  $serverProcess = Start-Process -FilePath (Join-Path $PgBin 'pg_ctl.exe') -ArgumentList $startArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $testRoot 'start.out') -RedirectStandardError (Join-Path $testRoot 'start.err')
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
  Write-Output 'PASS: isolated PostgreSQL contract tests (not Supabase Auth/Data API).'
} finally {
  & (Join-Path $PgBin 'pg_ctl.exe') -D $cluster -m fast -w stop | Out-Null
  Write-Output "Stopped local test cluster. Files retained at $testRoot"
}

