"""Password hashing, JWT issuing and verification."""
from datetime import UTC, datetime, timedelta

import bcrypt
from jose import JWTError, jwt

from app.core.config import get_settings

settings = get_settings()

# bcrypt silently truncates at 72 bytes; reject rather than accept a weaker hash
_MAX_PASSWORD_BYTES = 72
_ROUNDS = 12


def hash_password(raw: str) -> str:
    data = raw.encode("utf-8")
    if len(data) > _MAX_PASSWORD_BYTES:
        raise ValueError("Password must be 72 bytes or fewer")
    return bcrypt.hashpw(data, bcrypt.gensalt(rounds=_ROUNDS)).decode("utf-8")


def verify_password(raw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(raw.encode("utf-8"), hashed.encode("utf-8"))
    except (ValueError, TypeError):  # pragma: no cover - malformed hash
        return False


def create_access_token(subject: str, plant_id: str, roles: list[str],
                        expires_minutes: int | None = None) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=expires_minutes or settings.access_token_minutes)
    payload = {"sub": subject, "plant": plant_id, "roles": roles, "exp": expire}
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError:
        return None
