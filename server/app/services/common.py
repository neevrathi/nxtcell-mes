"""Cross-cutting helpers: numbering, audit trail, electronic signature."""
from __future__ import annotations

import hashlib
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.rbac import ROLES, SIGNED_ACTIONS
from app.models import AuditLog, ESignature, NumberSeries, User


class DomainError(Exception):
    """Raised when a business rule rejects an operation."""

    def __init__(self, message: str, code: str = "VALIDATION", detail: dict | None = None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.detail = detail or {}


def next_number(db: Session, series_code: str, at: datetime | None = None) -> str:
    at = at or datetime.now(UTC)
    series = db.get(NumberSeries, series_code)
    if series is None:
        series = NumberSeries(code=series_code, prefix=f"{series_code}-", next_value=1)
        db.add(series)
        db.flush()
    seq = series.next_value
    series.next_value = seq + 1
    pattern = series.pattern or "{prefix}{yy}{seq:5}"
    out = (pattern
           .replace("{prefix}", series.prefix)
           .replace("{yy}", f"{at.year % 100:02d}")
           .replace("{mm}", f"{at.month:02d}"))
    import re
    m = re.search(r"\{seq:(\d+)\}", out)
    if m:
        out = out.replace(m.group(0), str(seq).zfill(int(m.group(1))))
    return out


def record_audit(db: Session, *, user: User | None, command: str, entity: str = "",
                 entity_id: str | None = None, summary: str = "",
                 before: dict | None = None, after: dict | None = None,
                 signature_id: str | None = None, plant_id: str | None = None,
                 ip: str = "", source: str = "api") -> AuditLog:
    payload = f"{command}|{user.id if user else 'SYSTEM'}|{entity_id}|{datetime.now(UTC).isoformat()}"
    entry = AuditLog(
        user_id=user.id if user else None,
        user_name=user.name if user else "System",
        plant_id=plant_id or (user.default_plant_id if user else None),
        command=command, entity=entity, entity_id=entity_id, summary=summary,
        before=before, after=after, signature_id=signature_id, source=source, ip=ip,
        record_hash=hashlib.sha256(payload.encode()).hexdigest()[:32],
    )
    db.add(entry)
    return entry


def sign(db: Session, *, user: User, action: str, ref_type: str, ref_id: str | None,
         comment: str = "") -> ESignature:
    meaning = SIGNED_ACTIONS.get(action, action)
    role = (user.roles or ["" ])[0]
    payload = f"{action}|{ref_type}|{ref_id}|{user.id}|{datetime.now(UTC).isoformat()}"
    sig = ESignature(user_id=user.id, user_name=user.name,
                     role=ROLES[role].code if role in ROLES else role,
                     action=action, ref_type=ref_type, ref_id=ref_id, meaning=meaning,
                     comment=comment,
                     record_hash=hashlib.sha256(payload.encode()).hexdigest()[:32])
    db.add(sig)
    db.flush()
    return sig


def shift_of(at: datetime) -> str:
    h = at.hour
    return "A" if 6 <= h < 14 else "B" if 14 <= h < 22 else "C"


def luhn_check_digit(digits: str) -> str:
    total, double = 0, True
    for ch in reversed(digits):
        d = ord(ch) - 48
        if double:
            d *= 2
            if d > 9:
                d -= 9
        total += d
        double = not double
    return str((10 - total % 10) % 10)


def ean13_check_digit(d12: str) -> str:
    total = sum((ord(c) - 48) * (1 if i % 2 == 0 else 3) for i, c in enumerate(d12))
    return str((10 - total % 10) % 10)
