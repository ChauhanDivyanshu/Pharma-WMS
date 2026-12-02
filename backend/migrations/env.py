from logging.config import fileConfig
from sqlalchemy import engine_from_config, inspect, pool, text
from alembic import context

from database import Base
from runtime_config import load_database_url

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

database_url, _runtime_mode = load_database_url()
config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
target_metadata = Base.metadata


def run_migrations_offline():
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online():
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        if config.attributes.get("wms_legacy_schema_preflight_url") != database_url:
            table_names = set(inspect(connection).get_table_names())
            has_version_table = "alembic_version" in table_names
            application_tables = table_names - {"alembic_version"}
            if application_tables and not has_version_table:
                raise RuntimeError(
                    "Refusing to migrate an unversioned non-empty database. "
                    "Obtain owner approval for its lineage and a reviewed data-migration plan first."
                )
            if has_version_table and application_tables:
                current_revision = connection.execute(
                    text("SELECT version_num FROM alembic_version")
                ).scalar()
                if current_revision is None:
                    raise RuntimeError(
                        "Refusing to migrate a non-empty database with no recorded Alembic revision. "
                        "Do not stamp or repair it automatically."
                    )
            config.attributes["wms_legacy_schema_preflight_url"] = database_url
            # SQLAlchemy 2.x begins a read transaction for inspection. End it
            # before Alembic establishes its migration transaction; otherwise
            # SQLite may leave the revision-table insert uncommitted while its
            # non-transactional DDL remains visible.
            connection.rollback()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()
    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
