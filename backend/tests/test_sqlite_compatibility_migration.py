import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from alembic import command
from alembic.config import Config


BACKEND_DIR = Path(__file__).resolve().parents[1]
ALEMBIC_CONFIG = BACKEND_DIR / "alembic.ini"


class SQLiteCompatibilityMigrationTests(unittest.TestCase):
    def test_missing_legacy_columns_are_added_without_changing_rows(self):
        with tempfile.TemporaryDirectory(prefix="pharma-wms-migration-") as temp_dir:
            db_path = Path(temp_dir) / "migration-test.sqlite"
            database_url = f"sqlite:///{db_path.as_posix()}"
            env = {
                "WMS_ENV": "test",
                "DATABASE_URL": database_url,
            }
            config = Config(str(ALEMBIC_CONFIG))

            with patch.dict(os.environ, env, clear=False):
                command.upgrade(config, "0001_initial")
                connection = sqlite3.connect(db_path)
                try:
                    connection.execute(
                        "INSERT INTO users "
                        "(username, hashed_password, role, full_name, facility, token_version) "
                        "VALUES (?, ?, ?, ?, ?, ?)",
                        ("legacy-user", "preserved-hash", "operator", "Legacy User", None, 0),
                    )
                    connection.execute(
                        "INSERT INTO products "
                        "(name, sku, hsn_code, category, pack_size, storage_category) "
                        "VALUES (?, ?, ?, ?, ?, ?)",
                        ("Legacy Product", "LEGACY-1", "3004", "Formulation", "10x10", "cold"),
                    )
                    connection.execute("ALTER TABLE users DROP COLUMN created_at")
                    connection.execute("ALTER TABLE products DROP COLUMN storage_category")
                    connection.commit()
                finally:
                    connection.close()

                command.upgrade(config, "head")

            connection = sqlite3.connect(db_path)
            try:
                user = connection.execute(
                    "SELECT username, hashed_password, role, full_name, facility, token_version, created_at "
                    "FROM users WHERE username = ?",
                    ("legacy-user",),
                ).fetchone()
                product = connection.execute(
                    "SELECT name, sku, hsn_code, category, pack_size, storage_category "
                    "FROM products WHERE sku = ?",
                    ("LEGACY-1",),
                ).fetchone()
                revision = connection.execute(
                    "SELECT version_num FROM alembic_version"
                ).fetchone()[0]
            finally:
                connection.close()

            self.assertEqual(
                user,
                ("legacy-user", "preserved-hash", "operator", "Legacy User", None, 0, None),
            )
            self.assertEqual(
                product,
                ("Legacy Product", "LEGACY-1", "3004", "Formulation", "10x10", None),
            )
            self.assertEqual(revision, "0003_inward_carton_drafts")

            # Re-running the migration is idempotent and preserves the same rows.
            with patch.dict(os.environ, env, clear=False):
                command.upgrade(config, "head")
            connection = sqlite3.connect(db_path)
            try:
                self.assertEqual(
                    connection.execute("SELECT COUNT(*) FROM users").fetchone()[0],
                    1,
                )
                self.assertEqual(
                    connection.execute("SELECT COUNT(*) FROM products").fetchone()[0],
                    1,
                )
            finally:
                connection.close()

    def test_old_revision_reports_database_and_safe_migration_instructions(self):
        with tempfile.TemporaryDirectory(prefix="pharma-wms-revision-") as temp_dir:
            db_path = Path(temp_dir) / "old.sqlite"
            env = dict(os.environ, WMS_ENV="test", DATABASE_URL=f"sqlite:///{db_path.as_posix()}")
            with patch.dict(os.environ, env, clear=False):
                command.upgrade(Config(str(ALEMBIC_CONFIG)), "0002_legacy_sqlite_columns")
            result = subprocess.run(
                [sys.executable, "-c", "from database import init_db; init_db()"],
                cwd=BACKEND_DIR, env=env, capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(str(db_path), result.stderr)
            self.assertIn("0002_legacy_sqlite_columns", result.stderr)
            self.assertIn("0003_inward_carton_drafts", result.stderr)
            self.assertIn("back up the database", result.stderr)
            self.assertIn("alembic upgrade head", result.stderr)
            with sqlite3.connect(db_path) as connection:
                self.assertEqual(connection.execute("SELECT version_num FROM alembic_version").fetchone()[0], "0002_legacy_sqlite_columns")

    def test_compatibility_revision_refuses_unrecognized_database_without_mutation(self):
        with tempfile.TemporaryDirectory(prefix="pharma-wms-unrecognized-") as temp_dir:
            db_path = Path(temp_dir) / "unrecognized.sqlite"
            connection = sqlite3.connect(db_path)
            try:
                connection.execute("CREATE TABLE unrelated_records (id INTEGER PRIMARY KEY, value TEXT)")
                connection.execute("INSERT INTO unrelated_records (value) VALUES ('keep')")
                connection.commit()
            finally:
                connection.close()

            env = {"WMS_ENV": "test", "DATABASE_URL": f"sqlite:///{db_path.as_posix()}"}
            config = Config(str(ALEMBIC_CONFIG))
            with patch.dict(os.environ, env, clear=False):
                with self.assertRaisesRegex(RuntimeError, "unversioned non-empty database"):
                    command.upgrade(config, "head")

            connection = sqlite3.connect(db_path)
            try:
                self.assertEqual(
                    connection.execute("SELECT value FROM unrelated_records").fetchone()[0],
                    "keep",
                )
                self.assertEqual(
                    connection.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
                    ).fetchall(),
                    [("unrelated_records",)],
                )
            finally:
                connection.close()

    def test_compatibility_revision_refuses_missing_core_tables(self):
        with tempfile.TemporaryDirectory(prefix="pharma-wms-wrong-lineage-") as temp_dir:
            db_path = Path(temp_dir) / "wrong-lineage.sqlite"
            connection = sqlite3.connect(db_path)
            try:
                connection.execute("CREATE TABLE unrelated_records (id INTEGER PRIMARY KEY, value TEXT)")
                connection.execute("INSERT INTO unrelated_records (value) VALUES ('keep')")
                connection.execute(
                    "CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)"
                )
                connection.execute(
                    "INSERT INTO alembic_version (version_num) VALUES ('0001_initial')"
                )
                connection.commit()
            finally:
                connection.close()

            env = {"WMS_ENV": "test", "DATABASE_URL": f"sqlite:///{db_path.as_posix()}"}
            config = Config(str(ALEMBIC_CONFIG))
            with patch.dict(os.environ, env, clear=False):
                with self.assertRaisesRegex(RuntimeError, "required tables are missing"):
                    command.upgrade(config, "head")

            connection = sqlite3.connect(db_path)
            try:
                self.assertEqual(
                    connection.execute("SELECT value FROM unrelated_records").fetchone()[0],
                    "keep",
                )
                self.assertEqual(
                    connection.execute(
                        "SELECT version_num FROM alembic_version"
                    ).fetchone()[0],
                    "0001_initial",
                )
            finally:
                connection.close()
