# Build the web app for production and serve the build (release mode, no dev overhead)
Set-Location "$(Split-Path (Split-Path $PSScriptRoot))\maze-web"
npm run build
if ($LASTEXITCODE -eq 0) { npm run preview }
