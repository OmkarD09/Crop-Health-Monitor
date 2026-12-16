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

**Stop here for now.** The frontend scripts exist, but there is no page to serve or production build to run. The backend has no application entry point yet.

## Troubleshooting

| Symptom | Next check |
|---|---|
| Port 55432 is busy | Choose an unused local port via `DB_PORT` in `.env`, then rerun Compose. Use the same port in the host client. |
| Password authentication fails | Check the existing volume and local credentials. Preserve the volume and recover the original settings before changing anything. |
| Database is unhealthy | Run `docker compose logs --tail 40 db` locally. Redact personal information before sharing output. |
| Missing Python package | Confirm the command uses this project's `.venv` and includes the `geo,test` extras. |
| Build reports missing `index.html` | The application is still pending. Use the configuration checks above. |

Use `docker compose stop db` when finished and `docker compose up -d --wait db` to resume. Avoid removing volumes. No change to the system PostgreSQL installation is required.
