import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("MES_DATABASE_URL", "sqlite+pysqlite:///:memory:")

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.db import Base, get_db
from app.main import app
from app.seed import DEFAULT_PASSWORD, seed

test_engine = create_engine("sqlite+pysqlite:///:memory:",
                            connect_args={"check_same_thread": False},
                            poolclass=StaticPool)
TestSession = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)


@pytest.fixture(scope="session", autouse=True)
def _database():
    Base.metadata.create_all(test_engine)
    with TestSession() as db:
        seed(db, seed_int=20260827, history_days=12)
    yield
    Base.metadata.drop_all(test_engine)


@pytest.fixture()
def db():
    with TestSession() as session:
        yield session


@pytest.fixture()
def client(db):
    def _override():
        yield db
    app.dependency_overrides[get_db] = _override
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _token(client, username: str) -> str:
    r = client.post("/api/v1/auth/login",
                    json={"username": username, "password": DEFAULT_PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture()
def admin(client):
    return {"Authorization": f"Bearer {_token(client, 'neev.rathi')}"}


@pytest.fixture()
def planner(client):
    return {"Authorization": f"Bearer {_token(client, 'sunita.deshpande')}"}


@pytest.fixture()
def operator(client):
    return {"Authorization": f"Bearer {_token(client, 'pooja.rani')}"}


@pytest.fixture()
def qmanager(client):
    return {"Authorization": f"Bearer {_token(client, 'anjali.verma')}"}
