$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try {
    $dotnetPath = Join-Path $projectRoot '.tools\dotnet\dotnet.exe'
    if (-not (Test-Path $dotnetPath)) { $dotnetPath = (Get-Command dotnet -ErrorAction Stop).Source }
    Push-Location renderer
    try {
        npm ci --no-fund --no-audit
        if ($LASTEXITCODE) { throw 'npm ci failed' }
        npm run build
        if ($LASTEXITCODE) { throw 'Renderer build failed' }
        npm test
        if ($LASTEXITCODE) { throw 'Renderer tests failed' }
    } finally { Pop-Location }
    & $dotnetPath run --project tests/CalibrationShortcutSmoke/CalibrationShortcutSmoke.csproj
    if ($LASTEXITCODE) { throw 'Calibration shortcut tests failed' }
    & $dotnetPath run --project tests/EmotionKeysSmoke/EmotionKeysSmoke.csproj
    if ($LASTEXITCODE) { throw 'Emotion key tests failed' }
    & $dotnetPath run --project tests/CameraChoicesSmoke/CameraChoicesSmoke.csproj
    if ($LASTEXITCODE) { throw 'Camera selection tests failed' }
    & $dotnetPath run --project tests/GpuSmoke/GpuSmoke.csproj -- --selection
    if ($LASTEXITCODE) { throw 'GPU selection tests failed' }
    & $dotnetPath run --project tests/SliderSmoke/SliderSmoke.csproj
    if ($LASTEXITCODE) { throw 'Slider tests failed' }
    & $dotnetPath run --project tests/VslotsLinkSmoke/VslotsLinkSmoke.csproj
    if ($LASTEXITCODE) { throw 'VSLOTS link tests failed' }
    & $dotnetPath run --project tests/CameraSmoke/CameraSmoke.csproj
    if ($LASTEXITCODE) { throw 'Virtual-camera tests failed' }
    & $dotnetPath publish src/YuiTracking.App/YuiTracking.App.csproj -c Release -p:OutputPath=bin/Package/ -o dist/YuiTracking
    if ($LASTEXITCODE) { throw 'App publish failed' }
    Copy-Item README.md dist/YuiTracking/README.md
    Copy-Item THIRD-PARTY-NOTICES.txt dist/YuiTracking/THIRD-PARTY-NOTICES.txt
    Copy-Item LICENSE dist/YuiTracking/LICENSE
    Write-Host "Ready: $projectRoot\dist\YuiTracking\YuiTracking.exe"
} finally { Pop-Location }
