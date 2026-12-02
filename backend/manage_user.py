"""Provision an operator account locally; this module exposes no network endpoint."""

import argparse
from getpass import getpass

from database import SessionLocal, User, configure_database, init_db
from runtime_config import load_runtime_settings
from security import hash_password


def main():
    parser = argparse.ArgumentParser(description="Provision one Pharma WMS user in the configured central database")
    parser.add_argument("--username", required=True)
    parser.add_argument("--role", required=True)
    parser.add_argument("--full-name", required=True)
    parser.add_argument("--facility")
    args = parser.parse_args()

    settings = load_runtime_settings()
    if args.role not in settings.role_permissions:
        parser.error("Role is not source-defined or explicitly configured in ROLE_PERMISSIONS_JSON")
    if not args.username.strip() or len(args.username.strip()) > 50:
        parser.error("Username must contain 1-50 characters")
    if not args.full_name.strip() or len(args.full_name.strip()) > 100:
        parser.error("Full name must contain 1-100 characters")

    configure_database(settings.database_url)
    init_db()
    password = getpass("New password (minimum 12 characters): ")
    confirmation = getpass("Confirm password: ")
    if password != confirmation:
        parser.error("Passwords do not match")
    try:
        encoded_password = hash_password(password)
    except ValueError as exc:
        parser.error(str(exc))

    db = SessionLocal()
    try:
        username = args.username.strip().lower()
        if db.query(User).filter(User.username == username).first():
            parser.error("User already exists")
        db.add(User(
            username=username,
            hashed_password=encoded_password,
            role=args.role,
            full_name=args.full_name.strip(),
            facility=args.facility.strip() if args.facility else None,
        ))
        db.commit()
        print(f"User {username!r} provisioned with role {args.role!r}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
