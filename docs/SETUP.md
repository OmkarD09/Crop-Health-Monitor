# Set up a development machine

[Team guide](../README.md) · [Verification](TESTING.md)

These instructions target Windows PowerShell. Run each block from the directory containing [compose.yaml](../compose.yaml). Use a fresh copy for a new teammate. If the files are already installed, skip directly to the verification section.

## 1. Check prerequisites

The initial machine used Python 3.12.10, Node.js 24.19.0, npm 11.17.0 and Docker Compose 5.4.0 with Linux containers. Git is needed for repository collaboration. No GPU, satellite login or language model is needed for these checks.

```powershell
git --version
py -3.12 --version
node --version
npm.cmd --version
docker compose version
docker info --format '{{.ServerVersion}}'
Test-Path .\backend\pyproject.toml
Test-Path .\frontend\package-lock.json
```

If Docker cannot connect, start Docker Desktop and wait for the engine. Both path checks should return `True`. If either fails, verify the working directory and the [snapshot status](STATUS.md).

## 2. Initialise the local database

For a **new** database only, create a random password in a local file. The exclusive write below refuses to overwrite an existing file. See [.env.example](../.env.example) for the two settings. Never use a teammate's password.

```powershell
if (-not (Test-Path -LiteralPath '.env')) {
    py -3.12 -c "import secrets, pathlib; pathlib.Path('.env').open('x').write('POSTGRES_PASSWORD='+secrets.token_hex(32)+'\nDB_PORT=55432\n')"
}
docker compose config --quiet
docker compose up -d --wait db
docker compose ps
```

Compose exposes `127.0.0.1:55432` and stores data in a dedicated `farmdb` volume. The first run downloads the PostGIS image. For an existing database keep the original password. Editing the file alone does not rotate a password already stored in PostgreSQL.

## 3. Install dependencies

```powershell
py -3.12 -m venv .venv
npm.cmd --prefix frontend ci
.\.venv\Scripts\python.exe -m pip install -e ".\backend[geo,test]"
```

The Python executable path avoids PowerShell activation-policy issues. `npm ci` installs from the lockfile and replaces the local dependency tree. Python has version ranges in [pyproject.toml](../backend/pyproject.toml), so resolved versions may differ between machines.

## 4. Verify the setup

```powershell
npm.cmd --prefix frontend ls --depth=0
.\frontend\node_modules\.bin\tsc.cmd --project .\frontend\tsconfig.json --noEmit
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -c "import fastapi, rasterio, geopandas, pystac_client, psycopg; print(rasterio.__version__, rasterio.__gdal_version__)"
docker compose exec -T db psql -U crop_monitor -d crop_monitor -c "SELECT current_database(), postgis_lib_version(), ST_Area(ST_MakeEnvelope(0,0,100,100,3857));"
```

Expect a clean dependency tree, no TypeScript errors, no broken Python requirements and a database row with `crop_monitor`, a PostGIS version and `10000`. The square checks planar arithmetic only. See [Testing](TESTING.md) for the host-to-database check.

## 5. Launch and stop

After the initial installation, start Docker Desktop and run this one command from the project root.

```powershell
.\start.ps1
```

Wait for the ready message. Open [My farms](http://127.0.0.1:5174/) to create your account. Follow the [Phase 2 guide](PHASE2.md) to save your first farm. The script brings up the database, applies Alembic migrations, launches the API and Vite, and verifies the proxied health response. Leave this terminal open. [System status](http://127.0.0.1:5174/status) checks services every 30 seconds or when you select Check again.

From another PowerShell window in the same folder, check both routes, then stop the servers and database when finished.

```powershell
Invoke-RestMethod http://127.0.0.1:8001/api/health
Invoke-RestMethod http://127.0.0.1:5174/api/health
.\stop.ps1
```

Ctrl+C in the launch window stops the web processes and leaves the database available. Use `.\stop.ps1` for full shutdown. The database volume persists. Restart after Python changes. Vite reloads frontend changes automatically. [Verification](TESTING.md) includes the second-machine checklist.

## 6. Offline Redacted Demo

Run the entire 5-tab workflow without internet access, private farmer boundaries or external satellite/weather APIs using [samples/redacted_demo.json](../samples/redacted_demo.json) on an isolated temporary PostGIS database:

```powershell
.\demo_offline.ps1
```

Wait for `Offline demo ready at http://127.0.0.1:5174`, sign in with username `demo_farmer` and password printed in the terminal (`demo demonstration passphrase`), walk through **Home**, **My Farm**, **Alerts**, **Ask AI** and **Profile**, then press `Ctrl+C` to clean up servers and remove the disposable database automatically.

For an automated headless smoke test of the clean migration and offline redacted demo:

```powershell
.\.venv\Scripts\python.exe scripts/run_offline_demo.py --smoke-check
```

## Troubleshooting

| Symptom | Next check |
|---|---|
| Port 55432 is busy | Choose an unused local port via `DB_PORT` in `.env`, then rerun Compose. Use the same port in the host client. |
| Password authentication fails | Check the existing volume and local credentials. Preserve the volume and recover the original settings before changing anything. |
| Database is unhealthy | Run `docker compose logs --tail 40 db` locally. Redact personal information before sharing output. |
| Missing Python package | Confirm the command uses this project's `.venv` and includes the `geo,test` extras. |
| Build reports missing `index.html` | Confirm you have the Phase 1 files, including `frontend/index.html`. |
| Port 5174 or 8001 busy | Check for an existing project window. Close only your own development server. |
| Stale launch marker after a crash | Once you have verified both web servers and the runner have exited, remove only the leftover `.dev-running` and `.dev-stop` files from this project and restart. |

Use `docker compose stop db` when finished and `docker compose up -d --wait db` to resume. Avoid removing volumes. No change to the system PostgreSQL installation is required.
