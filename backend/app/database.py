"""Local database settings shared by the API and Alembic."""
from pathlib import Path

import psycopg
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT / ".env", extra="ignore", hide_input_in_errors=True
    )
    postgres_password: SecretStr = Field(min_length=1)
    db_port: int = Field(default=55432, ge=1, le=65535)
    db_name: str = Field(default="crop_monitor", pattern=r"^[a-zA-Z0-9_]+$")
    earth_search_stac_url: str = Field(default="https://earth-search.aws.element84.com/v1")
    planetary_computer_stac_url: str = Field(default="https://planetarycomputer.microsoft.com/api/stac/v1")
    planetary_computer_sas_url: str = Field(default="https://planetarycomputer.microsoft.com/api/sas/v1/sign")
    enmap_stac_url: str = Field(default="https://geoservice.dlr.de/eoc/ogc/stac/v1")
    bhoonidhi_user_id: str | None = None
    bhoonidhi_password: SecretStr | None = None
    dlr_eoc_username: str | None = None
    dlr_eoc_password: SecretStr | None = None
    ollama_base_url: str = Field(default="http://127.0.0.1:11434")
    nemotron_model: str = Field(default="nemotron-mini")
    qwen_model: str = Field(default="qwen2.5:7b")
    assistant_timeout_s: float = Field(default=12.0, ge=0.5, le=120.0)
    llm_api_key: SecretStr | None = None
    llm_base_url: str = Field(default="https://api.groq.com/openai/v1")
    llm_model: str = Field(default="llama-3.3-70b-versatile")
    open_meteo_url: str = Field(default="https://api.open-meteo.com/v1/forecast")
    monitor_interval_seconds: int = Field(default=0, ge=0, le=86400)
    data_dir: Path = Field(default=ROOT / "data")


def connect(database: str | None = None, **kwargs) -> psycopg.Connection:
    settings = Settings()
    return psycopg.connect(
        host="127.0.0.1",
        port=settings.db_port,
        user="crop_monitor",
        dbname=database or settings.db_name,
        password=settings.postgres_password.get_secret_value(),
        connect_timeout=3,
        options="-c statement_timeout=3000",
        **kwargs,
    )
