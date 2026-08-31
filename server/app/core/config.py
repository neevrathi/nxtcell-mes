"""Application settings, loaded from the environment."""
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="MES_", env_file=".env", extra="ignore")

    app_name: str = "Nxtcell MES"
    version: str = "4.2.1"
    environment: str = "development"

    # postgresql+psycopg://mes:mes@localhost:5432/mes in production
    database_url: str = "sqlite+pysqlite:///./nxtcell_mes.db"
    echo_sql: bool = False

    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 12 * 60

    # 21 CFR Part 11 style controls
    require_esignature: bool = True
    audit_retention_days: int = 2555

    cors_origins: list[str] = ["*"]
    default_plant: str = "PL-NOI"


@lru_cache
def get_settings() -> Settings:
    return Settings()
