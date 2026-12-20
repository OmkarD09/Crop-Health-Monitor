$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (!(Test-Path .env) -or !(Test-Path .venv\Scripts\python.exe) -or
        !(Test-Path frontend\node_modules\vite\bin\vite.js)) {
        throw "Setup incomplete. Follow docs/SETUP.md first."
    }
    docker compose up -d --wait db
    if ($LASTEXITCODE -ne 0) { throw "Check Docker Desktop and the project's .env." }
    & .\.venv\Scripts\python.exe dev.py
    if ($LASTEXITCODE -ne 0) { throw "Startup failed. See the messages above." }
} finally {
    Pop-Location
}
