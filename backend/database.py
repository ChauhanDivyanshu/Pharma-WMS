import os
from datetime import datetime
from sqlalchemy import create_engine, Column, Integer, String, Boolean, DateTime, ForeignKey, Text, NUMERIC, LargeBinary, event, text, inspect
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import Session as OrmSession, sessionmaker, relationship

engine = None
_configured_url = None
SessionLocal = sessionmaker(autocommit=False, autoflush=False)
Base = declarative_base()
SCHEMA_REVISION = "0003_inward_carton_drafts"


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(40), nullable=False)
    full_name = Column(String(100), nullable=False)
    facility = Column(String(100), nullable=True)
    token_version = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)


class Product(Base):
    __tablename__ = "products"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), unique=True, index=True, nullable=False)
    sku = Column(String(50), unique=True, index=True, nullable=False)
    hsn_code = Column(String(20), nullable=False)
    category = Column(String(50), default="Formulation")
    pack_size = Column(String(50), default="10x10 Strips")
    storage_category = Column(String(50), default="general")
    created_at = Column(DateTime, default=datetime.utcnow)
    batches = relationship("Batch", back_populates="product")


class Batch(Base):
    __tablename__ = "batches"
    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    batch_number = Column(String(50), index=True, nullable=False)
    mfg_date = Column(String(20), nullable=False)
    expiry_date = Column(String(20), nullable=False)
    mrp = Column(NUMERIC(10, 2), default=0.0)
    rate = Column(NUMERIC(10, 2), default=0.0)
    qc_status = Column(String(20), default="RELEASED")
    is_locked = Column(Boolean, nullable=False, default=False)
    lock_reason = Column(String(200), nullable=True)
    packing_conversion = Column(String(100), default="1 unit")
    created_at = Column(DateTime, default=datetime.utcnow)
    product = relationship("Product", back_populates="batches")
    cartons = relationship("Carton", back_populates="batch")


class Carton(Base):
    __tablename__ = "cartons"
    id = Column(Integer, primary_key=True, index=True)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=False)
    epc = Column(String(50), unique=True, index=True, nullable=True)
    barcode = Column(String(50), index=True, nullable=True)
    qr_code = Column(String(100), unique=True, index=True, nullable=True)
    location = Column(String(50), nullable=False)
    initial_quantity = Column(Integer, nullable=False)
    current_quantity = Column(Integer, nullable=False)
    is_sealed = Column(Boolean, default=True)
    is_picked = Column(Boolean, default=False)
    status = Column(String(30), default="SEALED")
    created_at = Column(DateTime, default=datetime.utcnow)
    batch = relationship("Batch", back_populates="cartons")


class StockLedger(Base):
    __tablename__ = "stock_ledger"
    id = Column(Integer, primary_key=True, index=True)
    carton_id = Column(Integer, nullable=True)
    action = Column(String(50), nullable=False)
    quantity_changed = Column(Integer, default=0)
    balance_after = Column(Integer, default=0)
    source_location = Column(String(50), nullable=True)
    destination_location = Column(String(50), nullable=True)
    reference_id = Column(String(160), nullable=True)
    operator = Column(String(100), default="system")
    notes = Column(Text, nullable=True)
    timestamp = Column(DateTime, default=datetime.utcnow)


class ChallanOrder(Base):
    __tablename__ = "challan_orders"
    id = Column(Integer, primary_key=True, index=True)
    challan_number = Column(String(50), unique=True, index=True, nullable=False)
    customer_name = Column(String(150), nullable=False)
    destination = Column(String(100), default="Customer Address")
    status = Column(String(30), default="PENDING")
    created_at = Column(DateTime, default=datetime.utcnow)
    items = relationship("ChallanItem", back_populates="order")


class ChallanItem(Base):
    __tablename__ = "challan_items"
    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("challan_orders.id"), nullable=False)
    product_name = Column(String(150), nullable=False)
    batch_number = Column(String(50), nullable=False)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)
    rate = Column(NUMERIC(10, 2), nullable=False, default=0)
    required_qty = Column(Integer, nullable=False)
    picked_qty = Column(Integer, default=0)
    packed_qty = Column(Integer, default=0)
    picked_by = Column(String(100), nullable=True)
    pick_type = Column(String(20), default="LOOSE")
    source_location = Column(String(50), nullable=False)
    is_completed = Column(Boolean, default=False)
    verification_status = Column(String(30), default="PENDING")
    order = relationship("ChallanOrder", back_populates="items")


class Location(Base):
    __tablename__ = "locations"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, index=True, nullable=False)
    floor = Column(String(20), nullable=False)
    zone = Column(String(50), nullable=True)
    rack_code = Column(String(20), nullable=True)
    shelf = Column(String(10), nullable=True)
    bin = Column(String(10), nullable=True)
    capacity = Column(Integer, default=0)
    location_type = Column(String(20), default="rack")
    is_active = Column(Boolean, default=True)
    category_restriction = Column(String(50), nullable=True)


class HandlingUnit(Base):
    __tablename__ = "handling_units"
    id = Column(Integer, primary_key=True, index=True)
    carton_id = Column(Integer, ForeignKey("cartons.id"), nullable=True)
    parent_handling_unit_id = Column(Integer, ForeignKey("handling_units.id"), nullable=True)
    level = Column(String(20), nullable=False)
    identifier = Column(String(50), nullable=True)
    quantity = Column(Integer, nullable=False)
    status = Column(String(20), default="SEALED")
    location = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)


class NonStockInvoiceLine(Base):
    __tablename__ = "non_stock_invoice_lines"
    id = Column(Integer, primary_key=True, index=True)
    inward_receipt_id = Column(Integer, nullable=True)
    description = Column(String(200), nullable=False)
    hsn = Column(String(20), nullable=False)
    amount = Column(NUMERIC(10, 2), nullable=False)
    exclusion_reason = Column(String(100), nullable=True)
    rule_used = Column(String(100), nullable=True)
    reviewer = Column(String(100), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)


class ApprovalRequest(Base):
    __tablename__ = "approval_requests"
    id = Column(Integer, primary_key=True, index=True)
    request_type = Column(String(50), nullable=False)
    reference_id = Column(String(100), nullable=True)
    requested_by = Column(String(100), nullable=False)
    approved_by = Column(String(100), nullable=True)
    status = Column(String(30), default="PENDING")
    reason = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)


class QCHold(Base):
    __tablename__ = "qc_holds"
    id = Column(Integer, primary_key=True, index=True)
    carton_id = Column(Integer, ForeignKey("cartons.id"), nullable=True)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=True)
    challan_item_id = Column(Integer, ForeignKey("challan_items.id"), nullable=True)
    reason = Column(String(200), nullable=False)
    raised_by = Column(String(100), nullable=False)
    resolved_by = Column(String(100), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    status = Column(String(20), default="ACTIVE")


class SystemSetting(Base):
    __tablename__ = "system_settings"
    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(100), unique=True, nullable=False)
    value = Column(Text, nullable=True)
    description = Column(String(200), nullable=True)
    updated_by = Column(String(100), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


def configure_database(database_url=None):
    """Configure the one service-side database; never silently select a local file."""
    global engine, _configured_url
    from runtime_config import load_database_url
    if database_url is None:
        database_url, _ = load_database_url()
    else:
        selected = dict(os.environ)
        selected["DATABASE_URL"] = database_url
        database_url, _ = load_database_url(selected)
    if engine is not None and _configured_url == database_url:
        return engine
    if engine is not None:
        engine.dispose()
    options = {"pool_pre_ping": True}
    if database_url.startswith("sqlite:"):
        options["connect_args"] = {"check_same_thread": False, "timeout": 30}
    engine = create_engine(database_url, **options)
    if database_url.startswith("sqlite:"):
        @event.listens_for(engine, "connect")
        def _enable_sqlite_foreign_keys(connection, _record):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    SessionLocal.configure(bind=engine)
    _configured_url = database_url
    return engine


def dispose_database():
    if engine is not None:
        engine.dispose()


def get_db():
    if engine is None:
        configure_database()
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


class InwardReceipt(Base):
    __tablename__ = "inward_receipts"
    id = Column(Integer, primary_key=True, index=True)
    invoice_number = Column(String(100), nullable=True, index=True)
    invoice_data = Column(Text, nullable=True)
    source_filename = Column(String(255), nullable=True)
    source_content_type = Column(String(100), nullable=True)
    source_document = Column(LargeBinary, nullable=True)
    status = Column(String(30), nullable=False, default="DRAFT")
    created_by = Column(String(100), nullable=False)
    reviewed_by = Column(String(100), nullable=True)
    verified_by = Column(String(100), nullable=True)
    posted_by = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    reviewed_at = Column(DateTime, nullable=True)
    verified_at = Column(DateTime, nullable=True)
    posted_at = Column(DateTime, nullable=True)
    lines = relationship("InwardReceiptLine", back_populates="receipt")


class InwardReceiptLine(Base):
    __tablename__ = "inward_receipt_lines"
    id = Column(Integer, primary_key=True, index=True)
    receipt_id = Column(Integer, ForeignKey("inward_receipts.id"), nullable=False)
    product_name = Column(String(150), nullable=False)
    hsn_code = Column(String(20), nullable=True)
    batch_number = Column(String(50), nullable=False)
    mfg_date = Column(String(20), nullable=True)
    expiry_date = Column(String(20), nullable=True)
    declared_quantity = Column(Integer, nullable=False)
    counted_quantity = Column(Integer, nullable=True)
    counted_by = Column(String(100), nullable=True)
    verified_quantity = Column(Integer, nullable=True)
    verified_by = Column(String(100), nullable=True)
    carton_count = Column(Integer, nullable=True)
    location = Column(String(100), nullable=True)
    rate = Column(NUMERIC(10, 2), nullable=True)
    mrp = Column(NUMERIC(10, 2), nullable=True)
    pack_size = Column(String(50), nullable=True)
    review_status = Column(String(30), nullable=False, default="PENDING_REVIEW")
    receipt = relationship("InwardReceipt", back_populates="lines")


class InwardCartonDraft(Base):
    __tablename__ = "inward_carton_drafts"
    id = Column(Integer, primary_key=True)
    line_id = Column(Integer, ForeignKey("inward_receipt_lines.id"), nullable=False, index=True)
    qr_code = Column(String(100), unique=True, nullable=False)
    quantity = Column(Integer, nullable=False)
    carton_id = Column(Integer, ForeignKey("cartons.id"), nullable=True, unique=True)


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"
    jti = Column(String(100), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class StockTransfer(Base):
    __tablename__ = "stock_transfers"
    id = Column(Integer, primary_key=True, index=True)
    carton_id = Column(Integer, ForeignKey("cartons.id"), nullable=False)
    source_location = Column(String(100), nullable=False)
    destination_location = Column(String(100), nullable=False)
    quantity = Column(Integer, nullable=False)
    moved_by = Column(String(100), nullable=False)
    status = Column(String(30), nullable=False, default="POSTED")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class StockReturn(Base):
    __tablename__ = "stock_returns"
    id = Column(Integer, primary_key=True, index=True)
    challan_id = Column(Integer, ForeignKey("challan_orders.id"), nullable=False)
    quantity = Column(Integer, nullable=False)
    reason = Column(String(300), nullable=False)
    status = Column(String(40), nullable=False, default="RECEIVED_PENDING_QC")
    received_by = Column(String(100), nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"
    key = Column(String(160), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    operation = Column(String(80), nullable=False)
    response_json = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


def init_db():
    """Check connectivity only. Schema changes are applied explicitly with Alembic."""
    db_engine = configure_database()
    with db_engine.connect() as connection:
        connection.execute(text("SELECT 1"))
        if "alembic_version" not in inspect(connection).get_table_names():
            raise RuntimeError("Database schema is not migrated; run `alembic upgrade head` before startup")
        revision = connection.execute(text("SELECT version_num FROM alembic_version")).scalar()
        if revision != SCHEMA_REVISION:
            # Do not print database URLs: they may contain credentials. For SQLite,
            # report the concrete file so migrations are applied to the same DB.
            if db_engine.url.drivername.startswith("sqlite") and db_engine.url.database not in (None, ":memory:"):
                target = f" SQLite file: {os.path.abspath(db_engine.url.database)}."
            else:
                target = " Check the configured DATABASE_URL (do not share credentials)."
            raise RuntimeError(
                f"Unsupported database revision {revision!r}; expected {SCHEMA_REVISION!r}."
                f"{target} Stop the server and back up the database; in the same environment, "
                "inspect `python -m alembic current` and `python -m alembic heads`, then "
                "run `python -m alembic upgrade head` only for a supported older revision."
            )


@event.listens_for(OrmSession, "before_flush")
def _keep_ledger_append_only(session, _flush_context, _instances):
    if any(isinstance(entry, StockLedger) for entry in session.dirty.union(session.deleted)):
        raise ValueError("Stock ledger entries are append-only and cannot be changed or deleted")