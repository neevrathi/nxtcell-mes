"""FastAPI dependencies: session, current user, permission guard."""
from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.rbac import can
from app.core.security import decode_token
from app.models import User

bearer = HTTPBearer(auto_error=False)


class Principal:
    def __init__(self, user: User, plant_id: str, request: Request):
        self.user = user
        self.plant_id = plant_id
        self.ip = request.client.host if request.client else ""

    @property
    def roles(self) -> list[str]:
        return self.user.roles or []


def current_principal(request: Request,
                      creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                      db: Session = Depends(get_db)) -> Principal:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    payload = decode_token(creds.credentials)
    if not payload:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    user = db.get(User, payload.get("sub"))
    if not user or not user.active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User is not active")
    return Principal(user, payload.get("plant") or user.default_plant_id, request)


def require(perm: str) -> Callable[..., Principal]:
    def _dep(principal: Principal = Depends(current_principal)) -> Principal:
        if not can(principal.roles, perm):
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                f"Permission '{perm}' is not granted to your role")
        return principal
    return _dep


def utcnow() -> datetime:
    return datetime.now(UTC)
