"""Role-checked authentication for approval endpoints.

Two credential forms, both HMAC-SHA256 signed with ``AUTH_JWT_SECRET``:

1. ``Authorization: Bearer <JWT>`` — HS256 JWT with ``sub``, ``role``
   (viewer | operator | admin) and ``exp`` claims, verified here with
   the standard library (no JWT dependency to drift).
2. Signed headers for automation: ``X-Actor``, ``X-Role`` and
   ``X-Signature`` = hex HMAC-SHA256(secret, "<actor>:<role>").

Viewers may read; only operators and admins may approve or reject.
Dev tokens (``POST /api/v1/auth/dev-token``) exist for local demos and
are issued only when ``AUTH_ALLOW_DEV_TOKENS=true``.
"""

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from enum import StrEnum

from fastapi import HTTPException, Request


class Role(StrEnum):
    VIEWER = "viewer"
    OPERATOR = "operator"
    ADMIN = "admin"

    @property
    def can_decide(self) -> bool:
        return self in (Role.OPERATOR, Role.ADMIN)


@dataclass(frozen=True)
class Actor:
    name: str
    role: Role


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def issue_jwt(actor: str, role: Role, secret: str, ttl_seconds: int = 3600) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": actor,
        "role": role.value,
        "iat": int(time.time()),
        "exp": int(time.time()) + ttl_seconds,
    }
    signing_input = ".".join(
        [
            _b64url_encode(json.dumps(header, separators=(",", ":")).encode()),
            _b64url_encode(json.dumps(payload, separators=(",", ":")).encode()),
        ]
    )
    signature = hmac.new(
        secret.encode(), signing_input.encode(), hashlib.sha256
    ).digest()
    return f"{signing_input}.{_b64url_encode(signature)}"


def verify_jwt(token: str, secret: str) -> Actor:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="malformed bearer token")
    signing_input = f"{parts[0]}.{parts[1]}"
    expected = hmac.new(
        secret.encode(), signing_input.encode(), hashlib.sha256
    ).digest()
    try:
        provided = _b64url_decode(parts[2])
        header = json.loads(_b64url_decode(parts[0]))
        payload = json.loads(_b64url_decode(parts[1]))
    except Exception:
        raise HTTPException(status_code=401, detail="malformed bearer token") from None
    if header.get("alg") != "HS256" or not hmac.compare_digest(expected, provided):
        raise HTTPException(status_code=401, detail="invalid token signature")
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="token expired")
    try:
        role = Role(str(payload.get("role", "")))
    except ValueError:
        raise HTTPException(status_code=401, detail="token has no valid role") from None
    actor = str(payload.get("sub", "")).strip()
    if not actor:
        raise HTTPException(status_code=401, detail="token has no subject")
    return Actor(name=actor, role=role)


def sign_actor_header(actor: str, role: Role, secret: str) -> str:
    return hmac.new(
        secret.encode(), f"{actor}:{role.value}".encode(), hashlib.sha256
    ).hexdigest()


def authenticate(request: Request, secret: str) -> Actor:
    authorization = request.headers.get("authorization", "")
    if authorization.lower().startswith("bearer "):
        return verify_jwt(authorization[7:].strip(), secret)

    actor = request.headers.get("x-actor", "").strip()
    role_raw = request.headers.get("x-role", "").strip().lower()
    signature = request.headers.get("x-signature", "").strip()
    if actor and role_raw and signature:
        try:
            role = Role(role_raw)
        except ValueError:
            raise HTTPException(status_code=401, detail="invalid role header") from None
        expected = sign_actor_header(actor, role, secret)
        if not hmac.compare_digest(expected, signature):
            raise HTTPException(
                status_code=401, detail="invalid actor header signature"
            )
        return Actor(name=actor, role=role)

    raise HTTPException(
        status_code=401,
        detail="authentication required: Bearer JWT or signed X-Actor/X-Role/X-Signature headers",
    )


def require_decider(request: Request, secret: str) -> Actor:
    actor = authenticate(request, secret)
    if not actor.role.can_decide:
        raise HTTPException(
            status_code=403,
            detail=f"role '{actor.role.value}' may not approve or reject; operator or admin required",
        )
    return actor
