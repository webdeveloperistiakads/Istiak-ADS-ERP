# Build release/frontend.zip and release/backend.zip for cPanel deployment.
# Run from repo root: powershell -ExecutionPolicy Bypass -File scripts/build_release.ps1

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ReleaseDir = Join-Path $RepoRoot "release"
$FrontendDir = Join-Path $RepoRoot "frontend"
$BackendDir = Join-Path $RepoRoot "backend"

New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null

Write-Host "==> Building static frontend (NEXT_PUBLIC_API_MODE=http)..."
Push-Location $FrontendDir
try {
    $env:NEXT_PUBLIC_API_MODE = "http"
    $env:NEXT_PUBLIC_SHOW_DEMO_LOGINS = "false"
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
} finally {
    Remove-Item Env:NEXT_PUBLIC_API_MODE -ErrorAction SilentlyContinue
    Remove-Item Env:NEXT_PUBLIC_SHOW_DEMO_LOGINS -ErrorAction SilentlyContinue
    Pop-Location
}

$OutDir = Join-Path $FrontendDir "out"
if (-not (Test-Path (Join-Path $OutDir "index.html"))) {
    throw "frontend/out/index.html missing after build."
}
if (-not (Test-Path (Join-Path $OutDir ".htaccess"))) {
    throw "frontend/out/.htaccess missing after build."
}

$FrontendZip = Join-Path $ReleaseDir "frontend.zip"
Remove-Item -Force $FrontendZip -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($OutDir, $FrontendZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Write-Host ("Created {0} ({1:N2} MB)" -f $FrontendZip, ((Get-Item $FrontendZip).Length / 1MB))

Write-Host "==> Staging backend release..."
$StageDir = Join-Path $ReleaseDir "_backend_stage"
Remove-Item -Recurse -Force $StageDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

$ExcludeDirs = @(
    ".venv", "__pycache__", ".pytest_tmp", ".pytest_cache", ".ruff_cache",
    "tests", "logs", "staticfiles", "mediafiles"
)
$ExcludeFiles = @(
    "*.sqlite3", "*.pyc", "*.pyo", ".env", ".env.local"
)

# Copy backend files cleanly using robocopy (exit codes 0-7 are success)
$robocopyArgs = @(
    $BackendDir, $StageDir, "/E", "/NFL", "/NDL", "/NJH", "/NJS",
    "/XD"
) + $ExcludeDirs + @("/XF") + $ExcludeFiles

& robocopy @robocopyArgs | Out-Null
if ($LASTEXITCODE -gt 7) {
    throw "robocopy failed with exit code $LASTEXITCODE"
}

$BackendZip = Join-Path $ReleaseDir "backend.zip"
Remove-Item -Force $BackendZip -ErrorAction SilentlyContinue
[System.IO.Compression.ZipFile]::CreateFromDirectory($StageDir, $BackendZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item -Recurse -Force $StageDir -ErrorAction SilentlyContinue

Write-Host ("Created {0} ({1:N2} MB)" -f $BackendZip, ((Get-Item $BackendZip).Length / 1MB))
Write-Host "Release artifacts ready in: $ReleaseDir"
