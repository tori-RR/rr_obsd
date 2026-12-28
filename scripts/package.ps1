$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content -Raw -LiteralPath (Join-Path $project 'manifest.json') | ConvertFrom-Json
$dist = Join-Path $project 'dist'
$plugin = Join-Path $dist 'rr_obsd'
$zip = Join-Path $dist ('rr_obsd-' + $manifest.version + '.zip')
Compress-Archive -LiteralPath $plugin -DestinationPath $zip -Force
$sha256 = [Security.Cryptography.SHA256]::Create()
$stream = [IO.File]::OpenRead($zip)
try { $hash = [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
finally { $stream.Dispose(); $sha256.Dispose() }
[pscustomobject]@{ Path = $zip; Bytes = (Get-Item -LiteralPath $zip).Length; SHA256 = $hash } | Format-List
