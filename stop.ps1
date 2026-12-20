$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (Test-Path .dev-running) {
        New-Item -ItemType File -Path .dev-stop -Force | Out-Null
        for ($attempt = 0; $attempt -lt 60 -and (Test-Path .dev-running); $attempt++) {
            Start-Sleep -Milliseconds 250
        }
        if (Test-Path .dev-running) { throw "Check the startup terminal before stopping Docker." }
    }
    docker compose stop db
    if ($LASTEXITCODE -ne 0) { throw "Could not stop the project database." }
} finally {
    Pop-Location
}
