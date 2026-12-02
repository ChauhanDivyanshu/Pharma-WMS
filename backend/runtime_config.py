"""Fail-closed runtime configuration for the shared Pharma WMS service."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping
from urllib.parse import urlsplit


SOURCE_ROLE_PERMISSIONS = {
    "picker": frozenset({"orders:read", "picking"}),
    "packer": frozenset({"orders:read", "picking", "picking:check", "picking:pack"}),
    "dispatcher": frozenset({"orders:read", "dispatch"}),
    "operator": frozenset({"inward", "inward:review", "inward:verify"}),
    "admin": frozenset({
        "dashboard", "inventory", "inward", "inward:check", "inward:post-grn",
        "inward:review", "inward:verify", "picking", "picking:check",
        "picking:pack", "orders:read", "dispatch", "batches",
        "inventory:transfer", "batches:qc",
    }),
    "superadmin": frozenset(
        {
            "dashboard", "inventory", "inward", "inward:check", "inward:post-grn",
            "inward:review", "inward:verify", "picking", "picking:check",
            "picking:pack", "orders:read", "dispatch", "batches", "batches:qc",
            "inventory:transfer", "returns", "audit", "approvals:read", "approvals:write",
        }
    ),
}

_PLACEHOLDER_SECRETS = {"changeme", "change-me", "secret", "password", "test", "jwt-secret"}
_ALLOWED_MODES = {"production", "development", "test"}


@dataclass(frozen=True)
class RuntimeSettings:
    mode: str
    database_url: str
    jwt_secret: str
    cors_origins: tuple[str, ...]
    role_permissions: dict[str, frozenset[str]]


def load_database_url(environ: Mapping[str, str] | None = None) -> tuple[str, str]:
    env = os.environ if environ is None else environ
    mode = env.get("WMS_ENV", "production").strip().lower()
    if mode not in _ALLOWED_MODES:
        raise ValueError("WMS_ENV must be production, development, or test")

    database_url = env.get("DATABASE_URL", "").strip()
    if not database_url:
        if mode == "development":
            # Keep the opt-in local database separate from both unversioned
            # legacy files. Its location is stable even when launched outside
            # the backend working directory.
            database_path = Path(__file__).resolve().parent / "pharma_wms_development.db"
            database_url = f"sqlite:///{database_path.as_posix()}"
        else:
            raise ValueError(
                f"DATABASE_URL is required when WMS_ENV={mode}; "
                "only explicit development mode selects local SQLite"
            )

    scheme = urlsplit(database_url).scheme.lower()
    if scheme.startswith("sqlite"):
        if mode == "production":
            raise ValueError("SQLite is development/test only; production requires PostgreSQL DATABASE_URL")
        if scheme != "sqlite":
            raise ValueError("DATABASE_URL uses an unsupported SQLite URL form")
    elif scheme not in {"postgresql", "postgresql+psycopg"}:
        raise ValueError("DATABASE_URL must use PostgreSQL, or explicit SQLite in development/test")
    elif scheme == "postgresql":
        # requirements.txt supplies psycopg v3 (not psycopg2), so make the
        # implicit PostgreSQL URL use the installed driver consistently.
        database_url = "postgresql+psycopg://" + database_url.split("://", 1)[1]

    return database_url, mode


def parse_cors_origins(value: str) -> tuple[str, ...]:
    origins = tuple(origin.strip().rstrip("/") for origin in value.split(",") if origin.strip())
    if not origins or "*" in origins:
        raise ValueError("CORS_ALLOWLIST must contain one or more exact origins; wildcard origins are forbidden")

    for origin in origins:
        parsed = urlsplit(origin)
        if parsed.scheme not in {"http", "https", "app"} or not parsed.netloc:
            raise ValueError("CORS_ALLOWLIST entries must be exact http(s) or app:// origins")
        if parsed.path or parsed.query or parsed.fragment or "*" in parsed.netloc:
            raise ValueError("CORS_ALLOWLIST entries must not contain paths, query strings, or wildcards")
    return origins


def load_runtime_settings(environ: Mapping[str, str] | None = None) -> RuntimeSettings:
    env = os.environ if environ is None else environ
    database_url, mode = load_database_url(env)

    jwt_secret = env.get("JWT_SECRET", "")
    if len(jwt_secret) < 32 or jwt_secret.strip().lower() in _PLACEHOLDER_SECRETS:
        raise ValueError("JWT_SECRET must be operator-supplied and at least 32 characters")

    cors_origins = parse_cors_origins(env.get("CORS_ALLOWLIST", ""))
    role_permissions = {
        role: frozenset(permissions)
        for role, permissions in SOURCE_ROLE_PERMISSIONS.items()
    }

    raw_mappings = env.get("ROLE_PERMISSIONS_JSON", "").strip()
    if raw_mappings:
        try:
            configured = json.loads(raw_mappings)
        except json.JSONDecodeError as exc:
            raise ValueError("ROLE_PERMISSIONS_JSON must be a JSON object of role names to permission arrays") from exc
        if not isinstance(configured, dict):
            raise ValueError("ROLE_PERMISSIONS_JSON must be a JSON object")
        for role, permissions in configured.items():
            if not isinstance(role, str) or not role.strip() or not isinstance(permissions, list):
                raise ValueError("Each ROLE_PERMISSIONS_JSON value must be an array of permission names")
            if any(not isinstance(permission, str) or not permission.strip() for permission in permissions):
                raise ValueError("Permission names must be non-empty strings")
            existing = role_permissions.get(role, frozenset())
            role_permissions[role] = existing.union(permission.strip() for permission in permissions)

    return RuntimeSettings(
        mode=mode,
        database_url=database_url,
        jwt_secret=jwt_secret,
        cors_origins=cors_origins,
        role_permissions=role_permissions,
    )
