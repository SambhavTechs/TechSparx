# Uploads cloud/worker.js to Cloudflare and sets up live sharing (the "Room").
# Run it from the TechSparx folder:
#     powershell -ExecutionPolicy Bypass -File cloud\deploy.ps1
# It asks for your Cloudflare Account ID and an API token. Nothing is saved.
# Your secrets (DATABASE_URL, GOOGLE_..., GITHUB_...) are kept as they are.

param([string]$Worker = 'techsparx-api')
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$account = (Read-Host 'Cloudflare Account ID').Trim()
$secure = Read-Host 'Cloudflare API token (typing is hidden)' -AsSecureString
$token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()
$code = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'worker.js'))
# The scapes are kept out of GitHub, in private\scapes-pack.js (keep a backup of it).
$packFile = Join-Path (Split-Path $PSScriptRoot) 'private\scapes-pack.js'
if (-not (Test-Path $packFile)) { Write-Host "Missing $packFile. Nothing was uploaded." -ForegroundColor Red; exit 1 }
$pack = 'export default ' + (ConvertTo-Json -InputObject ([IO.File]::ReadAllText($packFile)) -Compress) + ';'
$base = "https://api.cloudflare.com/client/v4/accounts/$account/workers/scripts/$Worker"
$headers = @{ Authorization = "Bearer $token" }

function Send-Worker([bool]$withMigration) {
  $meta = [ordered]@{
    main_module        = 'worker.js'
    compatibility_date = '2025-06-01'
    bindings           = @(@{ type = 'durable_object_namespace'; name = 'ROOMS'; class_name = 'Room' })
    keep_bindings      = @('secret_text', 'plain_text')
  }
  if ($withMigration) { $meta.migrations = @{ new_tag = 'v1'; new_sqlite_classes = @('Room') } }
  $json = ConvertTo-Json -InputObject $meta -Depth 6 -Compress
  $b = [guid]::NewGuid().ToString('N')
  $nl = "`r`n"
  $body = "--$b$nl" + "Content-Disposition: form-data; name=`"metadata`"$nl" + "Content-Type: application/json$nl$nl" + $json + $nl +
          "--$b$nl" + "Content-Disposition: form-data; name=`"worker.js`"; filename=`"worker.js`"$nl" + "Content-Type: application/javascript+module$nl$nl" + $code + $nl +
          "--$b$nl" + "Content-Disposition: form-data; name=`"pack.js`"; filename=`"pack.js`"$nl" + "Content-Type: application/javascript+module$nl$nl" + $pack + $nl +
          "--$b--$nl"
  Invoke-RestMethod -Method Put -Uri $base -Headers $headers -ContentType "multipart/form-data; boundary=$b" -Body ([Text.Encoding]::UTF8.GetBytes($body)) | Out-Null
}

function Get-Problem($err) {
  try { (($err.ErrorDetails.Message | ConvertFrom-Json).errors | ForEach-Object { $_.message }) -join ' ' } catch { $err.Exception.Message }
}

Write-Host "Uploading $Worker ..."
try {
  Send-Worker $true
} catch {
  $problem = Get-Problem $_
  # 412 Precondition Failed: the Room was set up on an earlier run, so its setup step is refused.
  if ($problem -match 'migration|tag|already|412|precondition') {
    Write-Host 'Live sharing was set up before; uploading the new code only.'
    try { Send-Worker $false } catch { Write-Host "Upload failed: $(Get-Problem $_)" -ForegroundColor Red; exit 1 }
  } else {
    Write-Host "Upload failed: $problem" -ForegroundColor Red
    Write-Host 'Check the Account ID, and that the token uses the "Edit Cloudflare Workers" template.'
    exit 1
  }
}

$settings = (Invoke-RestMethod -Uri "$base/settings" -Headers $headers).result
$names = $settings.bindings | ForEach-Object { $_.name }
Write-Host "Done. The Worker now has: $($names -join ', ')" -ForegroundColor Green
if ($names -notcontains 'DATABASE_URL') {
  Write-Host 'Warning: DATABASE_URL is missing. Add it again in Cloudflare (Settings, Variables and Secrets).' -ForegroundColor Yellow
}
if ($names -notcontains 'ROOMS') { Write-Host 'Warning: live sharing (ROOMS) did not get set up.' -ForegroundColor Yellow }
