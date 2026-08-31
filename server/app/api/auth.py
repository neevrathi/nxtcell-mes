"""Authentication and session."""
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, current_principal
from app.core.config import get_settings
from app.core.db import get_db
from app.core.rbac import ROLES, permissions_for
from app.core.security import create_access_token, verify_password
from app.models import User
from app.schemas import LoginRequest, SessionOut, TokenResponse, UserOut
from app.services.common import record_audit

router = APIRouter(prefix="/auth", tags=["auth"])
settings = get_settings()


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    user = db.scalars(select(User).where(User.username == body.username)).first()
    if not user or not user.active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid credentials")
    plant_id = body.plant_id or user.default_plant_id
    user.last_login_at = datetime.now(UTC)
    record_audit(db, user=user, command="auth.login", entity="users", entity_id=user.id,
                 summary=f"{user.name} signed in", plant_id=plant_id)
    db.commit()
    token = create_access_token(user.id, plant_id, user.roles or [])
    return TokenResponse(access_token=token, expires_in=settings.access_token_minutes * 60,
                         user=UserOut.model_validate(user))


@router.get("/session", response_model=SessionOut)
def session_info(principal: Principal = Depends(current_principal)) -> SessionOut:
    return SessionOut(user=UserOut.model_validate(principal.user), plant_id=principal.plant_id,
                      permissions=permissions_for(principal.roles))


@router.get("/roles")
def roles() -> list[dict]:
    return [{"code": r.code, "name": r.name, "description": r.description,
             "grants": list(r.grants), "permissions": permissions_for([r.code])}
            for r in ROLES.values()]
