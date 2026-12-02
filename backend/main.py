from fastapi import FastAPI, Depends, HTTPException, Query, UploadFile, File, Request
from fastapi.responses import JSONResponse
import os
import logging
import zipfile
import xml.etree.ElementTree as ET
import pytesseract
from PIL import Image, ImageOps
import io
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
from sqlalchemy.orm import Session
from datetime import datetime
import re
import fitz
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
import base64
import json
import uuid
from pathlib import Path
import calendar
from datetime import date

from database import (
    init_db, get_db, configure_database, dispose_database, SessionLocal,
    User, Product, Batch, Carton, StockLedger, ChallanOrder, ChallanItem,
    Location, HandlingUnit, NonStockInvoiceLine, ApprovalRequest,
    QCHold, SystemSetting, InwardReceipt, InwardReceiptLine, InwardCartonDraft, RevokedToken, StockTransfer,
    StockReturn, IdempotencyRecord
)
from runtime_config import load_runtime_settings, parse_cors_origins
from security import create_access_token, decode_access_token, verify_password, TOKEN_TTL_SECONDS

logger = logging.getLogger(__name__)
MAX_DOCUMENT_BYTES = 20 * 1024 * 1024
MAX_DOCUMENT_PAGES = 30
MAX_DOCX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
MAX_IMAGE_PIXELS = 40_000_000
SUPPORTED_IMAGE_SUFFIXES = {".bmp", ".gif", ".jpeg", ".jpg", ".png", ".tif", ".tiff", ".webp"}

if os.environ.get("TESSERACT_CMD"):
    pytesseract.pytesseract.tesseract_cmd = os.environ["TESSERACT_CMD"]
elif os.name == "nt" and Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe").is_file():
    pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

app = FastAPI(title="Pharma WMS API", version="2.0.0", docs_url=None, redoc_url=None, openapi_url=None)

try:
    _cors_origins = parse_cors_origins(os.environ.get("CORS_ALLOWLIST", ""))
except ValueError:
    _cors_origins = ()

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(_cors_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)

runtime_settings = None


def _permission_for(method: str, path: str):
    """Explicit route policy; routes not listed here are denied by default."""
    if path == "/api/auth/logout":
        return None
    exact = {
        ("GET", "/api/inventory/stats"): "dashboard",
        ("GET", "/api/inventory/items"): "inventory",
        ("GET", "/api/locations"): "inventory",
        ("GET", "/api/inward/locations"): "inward",
        ("POST", "/api/inward/master/product"): "inventory",
        ("POST", "/api/inward/master/location"): "inventory",
        ("GET", "/api/inventory/batches"): "batches",
        ("POST", "/api/inward/upload-invoice"): "inward",
        ("POST", "/api/inward/verify-carton-item"): "inward:verify",
        ("POST", "/api/inward/physical-verification"): "inward:check",
        ("POST", "/api/batches/fefo-allocate"): "picking",
        ("GET", "/api/batches"): "batches",
        ("POST", "/api/batches/qc-hold"): "batches:qc",
        ("POST", "/api/batches/qc-release"): "batches:qc",
        ("POST", "/api/approvals/create"): "approvals:write",
        ("GET", "/api/approvals/pending"): "approvals:read",
        ("POST", "/api/approvals/approve"): "approvals:write",
        ("POST", "/api/returns/create-return"): "returns",
        ("POST", "/api/invoice/non-stock"): "inward:review",
        ("GET", "/api/settings"): "settings:read",
        ("POST", "/api/settings"): "settings:write",
        ("POST", "/api/ocr/process"): "inward",
        ("GET", "/api/audit/logs"): "audit",
        ("POST", "/api/inventory/transfers"): "inventory:transfer",
    }
    if (method, path) in exact:
        return exact[(method, path)]
    if method == "GET" and re.fullmatch(r"/api/orders/challan/[^/]+", path):
        return "orders:read"
    if method == "GET" and re.fullmatch(r"/api/labels/carton/\d+", path):
        return "inventory"
    if method == "GET" and re.fullmatch(r"/api/inward/\d+", path):
        return "inward"
    if method == "POST" and re.fullmatch(r"/api/inward/\d+/lines/\d+/recount", path):
        return "inward:verify"
    if method == "POST" and re.fullmatch(r"/api/inward/\d+/review", path):
        return "inward:review"
    if method == "POST" and re.fullmatch(r"/api/inward/\d+/post-grn", path):
        return "inward:post-grn"
    if (method, path) == ("POST", "/api/orders/scan-pick"):
        return "picking"
    if (method, path) == ("POST", "/api/orders/pick-confirm"):
        return "picking:check"
    if (method, path) == ("POST", "/api/packing/pack-order"):
        return "picking:pack"
    if path in {
        "/api/dispatch/prepare-dispatch",
        "/api/dispatch/confirm-dispatch",
        "/api/dispatch/generate-challan-pdf",
    } and method == "POST":
        return "dispatch"
    if path == "/api/dispatch/prepare-dispatch" and method == "GET":
        return "dispatch"
    if path.startswith("/api/inward/") and method == "POST":
        return "inward"
    return "UNMAPPED"


def _active_settings():
    global runtime_settings
    if runtime_settings is None:
        runtime_settings = load_runtime_settings()
        configure_database(runtime_settings.database_url)
    return runtime_settings


@app.middleware("http")
async def authenticate_and_authorize(request: Request, call_next):
    path = request.url.path
    if request.method == "OPTIONS" or path in {"/api/health", "/api/auth/login"}:
        return await call_next(request)
    if not path.startswith("/api/"):
        return await call_next(request)

    try:
        settings = _active_settings()
    except ValueError as exc:
        return JSONResponse(status_code=503, content={"detail": f"Service configuration error: {exc}"})

    auth_header = request.headers.get("Authorization", "")
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return JSONResponse(status_code=401, content={"detail": "Bearer token required"})
    try:
        claims = decode_access_token(token, settings.jwt_secret)
        user_id = int(claims["sub"])
    except (ValueError, TypeError, KeyError):
        return JSONResponse(status_code=401, content={"detail": "Invalid or expired bearer token"})

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_id).first()
        revoked = db.query(RevokedToken).filter(RevokedToken.jti == claims["jti"]).first()
        if (
            user is None
            or revoked is not None
            or int(claims.get("ver", -1)) != int(user.token_version or 0)
        ):
            return JSONResponse(status_code=401, content={"detail": "Token is no longer valid"})
        permission = _permission_for(request.method, path)
        if permission == "UNMAPPED":
            return JSONResponse(status_code=403, content={"detail": "No authorization policy configured"})
        if permission and permission not in settings.role_permissions.get(user.role, frozenset()):
            return JSONResponse(status_code=403, content={"detail": "Permission denied"})
        request.state.principal = {
            "id": user.id,
            "username": user.username,
            "role": user.role,
            "full_name": user.full_name,
            "facility": user.facility,
            "jti": claims["jti"],
            "exp": claims["exp"],
        }
        return await call_next(request)
    finally:
        db.close()


def _principal(request: Request):
    principal = getattr(request.state, "principal", None)
    if principal is None:
        raise HTTPException(status_code=401, detail="Authenticated user required")
    return principal


def _expiry_date(value):
    """Parse supported legacy batch date forms without lexicographic sorting."""
    if not value:
        return None
    value = value.strip()
    for pattern in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y"):
        try:
            return datetime.strptime(value, pattern).date()
        except ValueError:
            pass
    for pattern in ("%m/%y", "%m-%y", "%m/%Y", "%m-%Y"):
        try:
            parsed = datetime.strptime(value, pattern)
            return date(parsed.year, parsed.month, calendar.monthrange(parsed.year, parsed.month)[1])
        except ValueError:
            pass
    return None

# ─── Authentication Endpoints ───

@app.on_event("startup")
def on_startup():
    global runtime_settings
    runtime_settings = load_runtime_settings()
    configure_database(runtime_settings.database_url)
    init_db()

@app.on_event("shutdown")
def on_shutdown():
    dispose_database()

class LoginRequest(BaseModel):
    username: str
    password: str
    selected_role: Optional[str] = None

class LogoutRequest(BaseModel):
    username: Optional[str] = "admin"
    role: Optional[str] = "admin"

@app.post("/api/auth/login")
def login(request: LoginRequest, db: Session = Depends(get_db)):
    uname = request.username.strip().lower()
    settings = _active_settings()
    db_user = db.query(User).filter(User.username == uname).first()
    if db_user is None or not verify_password(request.password, db_user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    if request.selected_role and request.selected_role != db_user.role:
        raise HTTPException(status_code=403, detail="Selected role does not match this employee account")
    permissions = sorted(settings.role_permissions.get(db_user.role, frozenset()))
    access_token, _jti = create_access_token(
        db_user.id, db_user.role, int(db_user.token_version or 0), settings.jwt_secret
    )
    db.add(StockLedger(
        action="USER_LOGIN",
        quantity_changed=0,
        balance_after=0,
        source_location="AUTH_GATEWAY",
        destination_location="SYSTEM",
        reference_id=f"SESSION-{db_user.username.upper()}",
        operator=db_user.username,
        notes="Authenticated sign-in"
    ))
    db.commit()

    return {
        "status": "success",
        "username": db_user.username,
        "role": db_user.role,
        "full_name": db_user.full_name,
        "facility": db_user.facility,
        "permissions": permissions,
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": TOKEN_TTL_SECONDS,
    }

@app.post("/api/auth/logout")
def logout(request: Request, body: Optional[LogoutRequest] = None, db: Session = Depends(get_db)):
    principal = _principal(request)
    expiry = datetime.utcfromtimestamp(int(principal["exp"]))
    db.add(RevokedToken(
        jti=principal["jti"],
        user_id=principal["id"],
        expires_at=expiry,
    ))
    db.add(StockLedger(
        action="USER_LOGOUT",
        quantity_changed=0,
        balance_after=0,
        source_location="AUTH_GATEWAY",
        destination_location="TERMINATED",
        reference_id=f"LOGOUT-{principal['username'].upper()}",
        operator=principal["username"],
        notes="Authenticated session terminated"
    ))
    db.commit()

    return {
        "status": "success",
        "message": f"Session closed for {principal['username']}",
        "timestamp": datetime.utcnow().isoformat()
    }

# ─── Inventory Endpoints ───

@app.get("/api/inventory/stats")
def get_inventory_stats(db: Session = Depends(get_db)):
    try:
        cartons = db.query(Carton).all()
        total_cartons = len(cartons)
        total_units = sum(c.current_quantity for c in cartons)
        sealed_cartons = sum(1 for c in cartons if c.is_sealed)
        loose_cartons = sum(1 for c in cartons if not c.is_sealed)
        active_batches = db.query(Batch).count()

        batches = db.query(Batch).all()
        fefo_info = []
        for b in batches:
            expiry = _expiry_date(b.expiry_date)
            fefo_info.append({
                "batch_number": b.batch_number,
                "product_name": b.product.name if b.product else "Unknown",
                "mfg_date": b.mfg_date,
                "expiry_date": b.expiry_date,
                "days_to_expiry": (expiry - date.today()).days if expiry else None,
                "qc_status": b.qc_status,
                "is_locked": b.is_locked,
            })
        fefo_info.sort(key=lambda x: _expiry_date(x["expiry_date"]) or date.max)

        return {
            "total_cartons": total_cartons,
            "total_units": total_units,
            "sealed_cartons": sealed_cartons,
            "loose_cartons": loose_cartons,
            "active_batches": active_batches,
            "compliance_status": "NOT_ASSESSED",
            "fefo_ranking": fefo_info[:10]  # Top 10 soonest-expiring batches
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

@app.get("/api/inventory/items")
def get_inventory_items(search: Optional[str] = "", db: Session = Depends(get_db)):
    items = []
    cartons = db.query(Carton).join(Batch).join(Product).all()
    for c in cartons:
        p = c.batch.product
        b = c.batch
        if search and search.lower() not in p.name.lower() and search.lower() not in b.batch_number.lower():
            continue
        items.append({
            "carton_id": c.id,
            "epc": c.epc,
            "barcode": c.barcode,
            "qr_code": c.qr_code,
            "product_name": p.name,
            "sku": p.sku,
            "hsn_code": p.hsn_code,
            "category": p.category,
            "pack_size": p.pack_size,
            "batch_number": b.batch_number,
            "mfg_date": b.mfg_date,
            "expiry_date": b.expiry_date,
            "mrp": b.mrp,
            "rate": b.rate,
            "current_quantity": c.current_quantity,
            "initial_quantity": c.initial_quantity,
            "location": c.location,
            "is_sealed": c.is_sealed,
            "is_picked": c.is_picked,
            "status": c.status,
        })
    return items

# ─── Location Endpoints ───

@app.get("/api/locations")
def get_locations(db: Session = Depends(get_db)):
    locations = db.query(Location).all()
    return [
        {
            "id": l.id,
            "name": l.name,
            "floor": l.floor,
            "zone": l.zone,
            "rack_code": l.rack_code,
            "shelf": l.shelf,
            "bin": l.bin,
            "capacity": l.capacity,
            "location_type": l.location_type,
            "is_active": l.is_active,
            "category_restriction": l.category_restriction
        }
        for l in locations
    ]


@app.get("/api/audit/logs")
def get_audit_logs(
    limit: int = Query(100, ge=1, le=500),
    before_id: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
):
    query = db.query(StockLedger)
    if before_id is not None:
        query = query.filter(StockLedger.id < before_id)
    entries = query.order_by(StockLedger.id.desc()).limit(limit).all()
    return [{
        "id": entry.id,
        "carton_id": entry.carton_id,
        "action": entry.action,
        "quantity_changed": entry.quantity_changed,
        "balance_after": entry.balance_after,
        "source_location": entry.source_location,
        "destination_location": entry.destination_location,
        "reference_id": entry.reference_id,
        "operator": entry.operator,
        "notes": entry.notes,
        "timestamp": entry.timestamp.isoformat() if entry.timestamp else None,
    } for entry in entries]


@app.get("/api/labels/carton/{carton_id}")
def get_carton_label(carton_id: int, db: Session = Depends(get_db)):
    carton = db.query(Carton).filter(Carton.id == carton_id).first()
    if carton is None:
        raise HTTPException(status_code=404, detail="Carton not found")
    if not carton.qr_code:
        raise HTTPException(status_code=409, detail="Carton has no configured QR payload")
    return {
        "carton_id": carton.id,
        "qr_payload": carton.qr_code,
        "rfid_encoded": False,
        "printer_status": "NOT_CONFIGURED",
    }


@app.post("/api/inventory/transfers")
def transfer_carton(req: dict, request: Request, db: Session = Depends(get_db)):
    """Move a complete carton between configured locations atomically."""
    actor = _principal(request)
    carton_id = req.get("carton_id")
    source = req.get("source_location")
    destination = req.get("destination_location")
    key_from_client = req.get("idempotency_key") or request.headers.get("Idempotency-Key")
    if not isinstance(carton_id, int) or not source or not destination or source == destination:
        raise HTTPException(status_code=422, detail="Carton and distinct source/destination locations are required")
    if not isinstance(key_from_client, str) or not key_from_client.strip() or len(key_from_client) > 120:
        raise HTTPException(status_code=422, detail="A unique Idempotency-Key is required for stock transfers")
    key = f"transfer:{actor['id']}:{key_from_client.strip()}"
    prior = db.query(IdempotencyRecord).filter(IdempotencyRecord.key == key).first()
    if prior and prior.response_json:
        if prior.operation != "stock-transfer":
            raise HTTPException(status_code=409, detail="Idempotency key was already used for another operation")
        return json.loads(prior.response_json)
    try:
        db.add(IdempotencyRecord(key=key, user_id=actor["id"], operation="stock-transfer"))
        db.flush()
        carton = db.query(Carton).filter(Carton.id == carton_id).with_for_update().first()
        if carton is None:
            raise HTTPException(status_code=404, detail="Carton not found")
        if carton.location != source:
            raise HTTPException(status_code=409, detail="Carton is no longer at the requested source location")
        if carton.current_quantity <= 0 or carton.batch.qc_status != "RELEASED" or carton.batch.is_locked:
            raise HTTPException(status_code=409, detail="Empty, locked, or QC-held stock cannot be transferred")
        source_location = db.query(Location).filter(
            Location.name == source, Location.is_active.is_(True)
        ).first()
        dest_location = db.query(Location).filter(
            Location.name == destination, Location.is_active.is_(True)
        ).first()
        if source_location is None or dest_location is None:
            raise HTTPException(status_code=422, detail="Both floor/rack locations must exist and be active")
        quantity = carton.current_quantity
        carton.location = dest_location.name
        transfer = StockTransfer(
            carton_id=carton.id,
            source_location=source_location.name,
            destination_location=dest_location.name,
            quantity=quantity,
            moved_by=actor["username"],
        )
        db.add(transfer)
        for action, from_location, to_location in (
            ("STOCK_TRANSFER_OUT", source_location.name, dest_location.name),
            ("STOCK_TRANSFER_IN", source_location.name, dest_location.name),
        ):
            db.add(StockLedger(
                carton_id=carton.id,
                action=action,
                quantity_changed=0,
                balance_after=quantity,
                source_location=from_location,
                destination_location=to_location,
                reference_id=f"TRANSFER-{key}",
                operator=actor["username"],
                notes="Whole-carton location transfer; quantity unchanged.",
            ))
        response = {
            "status": "success",
            "transfer_id": None,
            "carton_id": carton.id,
            "quantity": quantity,
            "source_location": source_location.name,
            "destination_location": dest_location.name,
        }
        idem = db.query(IdempotencyRecord).filter(IdempotencyRecord.key == key).first()
        idem.response_json = json.dumps(response)
        db.flush()
        response["transfer_id"] = transfer.id
        idem.response_json = json.dumps(response)
        db.commit()
        return response
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        prior = db.query(IdempotencyRecord).filter(IdempotencyRecord.key == key).first()
        if prior and prior.response_json:
            return json.loads(prior.response_json)
        raise HTTPException(status_code=409, detail="Transfer transaction conflicted; retry with the same idempotency key")


# ─── Inward & GRN Endpoints ───

@app.post("/api/inward/upload-invoice")
async def upload_and_parse_invoice(request: Request, file: UploadFile = File(...), db: Session = Depends(get_db)):
    """Persist an invoice as an OCR draft; no OCR result is accepted as stock."""
    try:
        actor = _principal(request)
        content = await file.read(MAX_DOCUMENT_BYTES + 1)
        if len(content) > MAX_DOCUMENT_BYTES:
            raise HTTPException(status_code=413, detail="Invoice file exceeds the 20 MiB limit")
        extracted = extract_document_text(content, file.filename or "")
        parsed_data = parse_mask_invoice_text(extracted["text"])
        parsed_data["document_processing"] = {
            "file_type": extracted["file_type"],
            "method": extracted["method"],
            "pages": extracted["pages"],
        }
        receipt = InwardReceipt(
            invoice_number=parsed_data.get("invoice_number"),
            invoice_data=json.dumps(parsed_data, ensure_ascii=False),
            source_filename=Path(file.filename or "invoice").name[:255],
            source_content_type=file.content_type or "application/octet-stream",
            source_document=content,
            status="DRAFT",
            created_by=actor["username"],
        )
        db.add(receipt)
        db.commit()
        parsed_data.update({
            "receipt_id": receipt.id,
            "status": receipt.status,
            "review_required": True,
            "stock_posted": False,
        })
        return parsed_data
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        logger.exception("Could not save uploaded invoice draft")
        raise HTTPException(status_code=500, detail="Invoice upload could not be saved")


def _ocr_image(image: Image.Image) -> str:
    try:
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise HTTPException(status_code=413, detail="Image dimensions exceed the OCR limit")
        normalized = ImageOps.exif_transpose(image).convert("RGB")
        return pytesseract.image_to_string(normalized, config="--psm 6", timeout=45)
    except pytesseract.TesseractNotFoundError as exc:
        raise HTTPException(
            status_code=503,
            detail="Tesseract OCR is not installed or is not available on the backend PATH",
        ) from exc
    except (pytesseract.TesseractError, RuntimeError) as exc:
        raise HTTPException(status_code=422, detail="OCR could not read this image") from exc


def _extract_image_text(content: bytes) -> tuple[str, int]:
    try:
        with Image.open(io.BytesIO(content)) as image:
            page_count = getattr(image, "n_frames", 1)
            if page_count > MAX_DOCUMENT_PAGES:
                raise HTTPException(status_code=413, detail="Image document exceeds the 30-page limit")
            pages = []
            for frame in range(page_count):
                image.seek(frame)
                pages.append(_ocr_image(image.copy()))
            return "\n".join(pages), page_count
    except HTTPException:
        raise
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Image file is invalid or unreadable") from exc


def _extract_pdf_text(content: bytes) -> tuple[str, str, int]:
    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="The selected file is not a valid PDF")
    try:
        reader = PdfReader(io.BytesIO(content), strict=False)
        if reader.is_encrypted:
            raise HTTPException(status_code=422, detail="Password-protected PDFs are not supported")
        if not reader.pages:
            raise HTTPException(status_code=422, detail="PDF contains no pages")
        if len(reader.pages) > MAX_DOCUMENT_PAGES:
            raise HTTPException(status_code=413, detail="PDF exceeds the 30-page limit")
    except HTTPException:
        raise
    except Exception as exc:
        logger.info("Native PDF text reader could not open the document: %s", exc)
        raise HTTPException(status_code=422, detail="PDF is invalid or could not be opened") from exc

    extracted_pages = []
    pages_needing_ocr = []
    for index, page in enumerate(reader.pages):
        try:
            text = page.extract_text(extraction_mode="layout") or ""
        except Exception as exc:
            logger.warning("PDF text extraction failed on page %s; attempting OCR: %s", index + 1, exc)
            text = ""
        extracted_pages.append(text)
        if len(text.strip()) < 30:
            pages_needing_ocr.append(index)

    method = "pdf-text"
    if pages_needing_ocr:
        try:
            with fitz.open(stream=content, filetype="pdf") as document:
                if document.needs_pass:
                    raise HTTPException(status_code=422, detail="Password-protected PDFs are not supported")
                for index in pages_needing_ocr:
                    page = document.load_page(index)
                    scale = min(250 / 72, 4000 / page.rect.width, 4000 / page.rect.height)
                    pixmap = page.get_pixmap(
                        matrix=fitz.Matrix(scale, scale),
                        colorspace=fitz.csGRAY,
                        alpha=False,
                    )
                    image = Image.frombytes("L", (pixmap.width, pixmap.height), pixmap.samples)
                    extracted_pages[index] = _ocr_image(image)
            method = "pdf-ocr" if len(pages_needing_ocr) == len(extracted_pages) else "pdf-text+ocr"
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Could not render scanned PDF pages for OCR")
            raise HTTPException(
                status_code=422,
                detail="Scanned PDF could not be rendered; check that it is valid and not password-protected",
            ) from exc

    return "\n\n".join(extracted_pages), method, len(extracted_pages)


def _extract_docx_text(content: bytes) -> tuple[str, int, bool]:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 1000 or sum(entry.file_size for entry in entries) > MAX_DOCX_UNCOMPRESSED_BYTES:
                raise HTTPException(status_code=413, detail="Word document expands beyond the allowed size")
            if "word/document.xml" not in archive.namelist():
                raise HTTPException(status_code=415, detail="Only modern Word .docx documents are supported")
            root = ET.fromstring(archive.read("word/document.xml"))
            paragraphs = []
            for paragraph in root.iter():
                if paragraph.tag.endswith("}p"):
                    value = "".join(
                        node.text or ""
                        for node in paragraph.iter()
                        if node.tag.endswith("}t")
                    ).strip()
                    if value:
                        paragraphs.append(value)

            text_parts = ["\n".join(paragraphs)]
            images = [
                entry for entry in entries
                if entry.filename.startswith("word/media/")
                and Path(entry.filename).suffix.lower() in SUPPORTED_IMAGE_SUFFIXES
            ]
            if len(images) > MAX_DOCUMENT_PAGES:
                raise HTTPException(status_code=413, detail="Word document contains too many embedded images")
            for image_file in images:
                image_bytes = archive.read(image_file)
                with Image.open(io.BytesIO(image_bytes)) as image:
                    if image.width * image.height > MAX_IMAGE_PIXELS:
                        raise HTTPException(status_code=413, detail="Embedded image dimensions exceed the OCR limit")
                    text_parts.append(_ocr_image(image))
            return "\n".join(part for part in text_parts if part), 1, bool(images)
    except HTTPException:
        raise
    except (zipfile.BadZipFile, KeyError, ET.ParseError, OSError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Word document is invalid or unreadable") from exc


def extract_document_text(content: bytes, filename: str) -> dict:
    """Extract native text where available and OCR raster content without Poppler."""
    suffix = Path(filename).suffix.lower()
    if suffix == ".pdf":
        text, method, pages = _extract_pdf_text(content)
        return {"text": text, "file_type": "pdf", "method": method, "pages": pages}
    if suffix == ".docx":
        text, pages, has_images = _extract_docx_text(content)
        method = "docx-text+image-ocr" if has_images else "docx-text"
        return {"text": text, "file_type": "docx", "method": method, "pages": pages}
    if suffix in SUPPORTED_IMAGE_SUFFIXES:
        text, pages = _extract_image_text(content)
        return {"text": text, "file_type": "image", "method": "image-ocr", "pages": pages}
    raise HTTPException(
        status_code=415,
        detail="Unsupported file type. Upload an image, PDF, or modern Word (.docx) document",
    )


def _parse_invoice_number(value: str) -> Optional[float]:
    match = re.search(r"\d[\d,]*(?:\.\d{1,2})?", value)
    return float(match.group(0).replace(",", "")) if match else None


def parse_mask_invoice_text(text: str) -> dict:
    """Return OCR candidates only; uncertain/missing values remain empty for human review."""
    def field(pattern):
        found = re.search(pattern, text, re.IGNORECASE | re.MULTILINE)
        return found.group(1).strip() if found else None

    invoice_number = field(r"(?<![A-Z-])Invoice\s*(?:No\.?|Number)\s*[:\-]?\s*([A-Z0-9/\-]+)")
    if not invoice_number:
        invoice_number = field(r"\bBill\s*No\.?\s*[:\-]?\s*([A-Z0-9/\-]+)")
    invoice_date = field(r"(?:Invoice\s*)?(?:Date|Dated)\s*[:\-]?\s*(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})")
    eway_bill_no = field(r"E.?way\s*Bill\s*No\.?\s*[:\-]?\s*(\d+)")
    consignee = None
    lines = text.splitlines()
    for line_index, line in enumerate(lines):
        party_label = re.search(r"Party\s*Name\s*:", line, re.I)
        if not party_label:
            continue
        same_line_value = line[party_label.end():].strip()
        if same_line_value:
            consignee = same_line_value
        elif line_index + 1 < len(lines):
            party_line_parts = [
                value.strip()
                for value in re.split(r"\s{2,}", lines[line_index + 1].strip())
                if value.strip()
            ]
            consignee = party_line_parts[-1] if party_line_parts else None
        break
    gstin = field(r"GSTIN\s*[:\-]?\s*([0-9A-Z]{15})")
    transporter = field(r"Transporter\s*[:\-]?\s*([^\n]+)")
    vehicle_number = field(r"(?:Vehicle\s*No\.?|Reg\s*No\.?)\s*[:\-]?\s*([A-Z0-9\-]+)")
    cases = field(r"\bCases\s*[:\-]?\s*(\d[\d,]*)")

    inventory_items = []
    non_stock_lines = []
    table_header = next(
        (
            line for line in text.splitlines()
            if re.search(r"S\.?\s*N\.?", line, re.I)
            and re.search(r"HSN\s*Code", line, re.I)
            and re.search(r"Product\s*Name", line, re.I)
        ),
        None,
    )
    if table_header:
        in_table = False
        for raw_line in text.splitlines():
            if raw_line == table_header:
                in_table = True
                continue
            if not in_table:
                continue
            if re.search(r"^\s*(?:CLASS|TOTAL)\b", raw_line, re.I):
                break
            row_match = re.match(
                r"^\s*\d{1,3}\s*\.\s*(?P<hsn>\d{4,8})\s+(?P<product>.+?)\s+"
                r"\d[\d,]*\.\d{2}\s+(?P<pack>\S+(?:\s+\([^)]*\))?)\s+"
                r"(?P<batch>\S+)\s+.*?\s+(?P<mfg>\d{1,2}/\d{2,4})\s+"
                r"(?P<expiry>\d{1,2}/\d{2,4})\s+(?P<quantity>\d[\d,]*)\s+"
                r"(?P<mrp>\d[\d,]*\.\d{2})\s+(?P<rate>\d[\d,]*\.\d{2})\b",
                raw_line,
                re.I,
            )
            serial_match = re.match(r"^\s*\d{1,3}\s*\.\s*(\d{4,8})\s+(.+?)\s*$", raw_line)
            if not serial_match:
                continue
            hsn = serial_match.group(1)
            description = re.split(r"\s+\d[\d,]*\.\d{2}\b", serial_match.group(2), maxsplit=1)[0].strip()
            product_name = row_match.group("product").strip() if row_match else description
            if not product_name:
                continue
            # Service charges must never be classified as stock based on their description.
            is_medicine = not hsn.startswith("99") and (hsn.startswith("30") or bool(
                re.search(r"\b(?:CAPS?|TABS?|OINT|INJ|SYR|SUSP|DROP|GEL|CREAM)\b", product_name, re.I)
            ))
            if not is_medicine:
                amounts = re.findall(r"\d[\d,]*\.\d{2}", raw_line)
                non_stock_lines.append({
                    "description": product_name[:200],
                    "hsn": hsn or None,
                    "amount": float(amounts[-1].replace(",", "")) if amounts else None,
                    "reason": "Non-medicine invoice line; human review required",
                })
                continue
            if not row_match:
                # Do not silently lose a recognizable row when its column layout differs.
                inventory_items.append({
                    "line_no": len(inventory_items) + 1, "product_name": product_name[:150],
                    "hsn_code": hsn, "batch_number": None, "mfg_date": None,
                    "expiry_date": None, "declared_strips": None, "case_count": None,
                    "strips_per_case": None, "pack_size": None, "rate": None,
                    "mrp": None, "allocated_space": None, "review_required": True,
                })
                continue
            inventory_items.append({
                "line_no": len(inventory_items) + 1,
                "product_name": product_name[:150],
                "hsn_code": hsn or None,
                "batch_number": row_match.group("batch"),
                "mfg_date": row_match.group("mfg"),
                "expiry_date": row_match.group("expiry"),
                "declared_strips": int(row_match.group("quantity").replace(",", "")),
                "case_count": None,
                "strips_per_case": None,
                "pack_size": row_match.group("pack"),
                "rate": float(row_match.group("rate").replace(",", "")),
                "mrp": float(row_match.group("mrp").replace(",", "")),
                "allocated_space": None,
                "review_required": True,
            })

    if not table_header:
        indicators = (" CAP", " TAB", " OINT", " INJ", " SYR", " SUSP", " DROP", " GEL", " CREAM")
        for raw_line in text.splitlines():
            line = raw_line.strip()
            upper = f" {line.upper()} "
            if not line:
                continue
            if any(word in upper for word in (" FREIGHT ", " INSURANCE ", " PACKING ", " HANDLING ", " TRANSPORT ")):
                amount = re.search(r"(?<!\w)(\d[\d,]*\.\d{2})(?!\w)", line)
                non_stock_lines.append({
                    "description": line[:200],
                    "hsn": field(r"HSN(?:\s*Code)?\s*[:\-]?\s*(\d{4,8})") or None,
                    "amount": float(amount.group(1).replace(",", "")) if amount else None,
                    "reason": "OCR candidate; human review required",
                })
            if not any(indicator in upper for indicator in indicators):
                continue
            batch = re.search(r"\b(?:Batch(?:\s*(?:No\.?|Number))?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9/-]{2,})", line, re.I)
            expiry = re.search(r"\b(?:Exp(?:iry)?(?:\s*Date)?)\s*[:#\-]?\s*(\d{1,2}[-/]\d{2,4})", line, re.I)
            mfg = re.search(r"\b(?:Mfg|Mfd|Manufactured)(?:\s*Date)?\s*[:#\-]?\s*(\d{1,2}[-/]\d{2,4})", line, re.I)
            qty = re.search(r"\b(?:Qty|Quantity|Units|Strips)\s*[:#\-]?\s*(\d[\d,]*)", line, re.I)
            hsn = re.search(r"\bHSN(?:\s*Code)?\s*[:#\-]?\s*(\d{4,8})", line, re.I)
            inventory_items.append({
                "line_no": len(inventory_items) + 1,
                "product_name": line[:150],
                "hsn_code": hsn.group(1) if hsn else None,
                "batch_number": batch.group(1) if batch else None,
                "mfg_date": mfg.group(1) if mfg else None,
                "expiry_date": expiry.group(1) if expiry else None,
                "declared_strips": int(qty.group(1).replace(",", "")) if qty else None,
                "case_count": None,
                "strips_per_case": None,
                "pack_size": None,
                "rate": None,
                "mrp": None,
                "allocated_space": None,
                "review_required": True,
            })

    return {
        "invoice_number": invoice_number,
        "invoice_date": invoice_date,
        "eway_bill_no": eway_bill_no,
        "consignee": consignee,
        "gstin": gstin,
        "transporter": transporter,
        "vehicle_number": vehicle_number,
        "total_cases_declared": int(cases.replace(",", "")) if cases else None,
        "raw_lines_found": len(inventory_items),
        "filtered_non_stock_lines": non_stock_lines,
        "inventory_items": inventory_items,
        "review_required": True,
    }


@app.get("/api/inward/locations")
def inward_locations(db: Session = Depends(get_db)):
    return [{"name": loc.name, "floor": loc.floor} for loc in
            db.query(Location).filter(Location.is_active.is_(True)).order_by(Location.name).all()]


@app.post("/api/inward/master/product")
def create_inward_product(req: dict, request: Request, db: Session = Depends(get_db)):
    actor = _principal(request)
    name = str(req.get("name") or "").strip()
    sku = str(req.get("sku") or "").strip()
    hsn = str(req.get("hsn_code") or "").strip()
    pack = str(req.get("pack_size") or "").strip()
    if not name or len(name) > 150 or not sku or len(sku) > 50 or not hsn or len(hsn) > 20 or not pack or len(pack) > 50:
        raise HTTPException(status_code=422, detail="Product name, SKU, HSN and pack size are required within their length limits")
    if db.query(Product).filter((Product.name == name) | (Product.sku == sku)).first():
        raise HTTPException(status_code=409, detail="Product name or SKU already exists; use the existing product master")
    db.add(Product(name=name, sku=sku, hsn_code=hsn, pack_size=pack))
    db.add(StockLedger(action="PRODUCT_MASTER_CREATE", quantity_changed=0, balance_after=0,
                       reference_id=f"SKU:{sku}", operator=actor["username"], notes=f"Product master created: {name}"))
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Product could not be created; check for duplicate name or SKU")
    return {"status": "success"}


@app.post("/api/inward/master/location")
def create_inward_location(req: dict, request: Request, db: Session = Depends(get_db)):
    actor = _principal(request)
    name = str(req.get("name") or "").strip()
    if not re.fullmatch(r"BASEMENT-[A-Z0-9-]{1,40}", name):
        raise HTTPException(status_code=422, detail="Use a configured basement code such as BASEMENT-A")
    if db.query(Location).filter_by(name=name).first():
        raise HTTPException(status_code=409, detail="Location already exists")
    db.add(Location(name=name, floor="Basement", location_type="space", is_active=True))
    db.add(StockLedger(action="LOCATION_MASTER_CREATE", quantity_changed=0, balance_after=0,
                       reference_id=name, operator=actor["username"], notes="Basement location created"))
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Location could not be created; check for duplicates")
    return {"status": "success"}


@app.get("/api/inward/{receipt_id}")
def get_inward_receipt(receipt_id: int, db: Session = Depends(get_db)):
    receipt = db.query(InwardReceipt).filter_by(id=receipt_id).first()
    if not receipt:
        raise HTTPException(status_code=404, detail="Inward receipt not found")
    lines = db.query(InwardReceiptLine).filter_by(receipt_id=receipt_id).order_by(InwardReceiptLine.id).all()
    items = []
    for line in lines:
        drafts = db.query(InwardCartonDraft).filter_by(line_id=line.id).order_by(InwardCartonDraft.id).all()
        approval = db.query(ApprovalRequest).filter_by(reference_id=f"INWARD-{receipt_id}-LINE-{line.id}").order_by(ApprovalRequest.id.desc()).first()
        items.append({"id": line.id, "product_name": line.product_name, "batch_number": line.batch_number,
                      "hsn_code": line.hsn_code, "mfg_date": line.mfg_date, "expiry_date": line.expiry_date,
                      "declared_quantity": line.declared_quantity, "counted_quantity": line.counted_quantity,
                      "verified_quantity": line.verified_quantity, "carton_count": line.carton_count,
                      "location": line.location, "pack_size": line.pack_size,
                      "rate": float(line.rate) if line.rate is not None else None,
                      "mrp": float(line.mrp) if line.mrp is not None else None,
                      "review_status": line.review_status,
                      "approval": {"id": approval.id, "status": approval.status} if approval else None,
                      "cartons": [{"id": d.id, "qr_code": d.qr_code, "quantity": d.quantity, "carton_id": d.carton_id} for d in drafts]})
    return {"receipt_id": receipt.id, "invoice_number": receipt.invoice_number, "receipt_status": receipt.status,
            "reviewed_by": receipt.reviewed_by, "verified_by": receipt.verified_by, "lines": items}


@app.post("/api/inward/{receipt_id}/review")
def review_inward_receipt(receipt_id: int, request: Request, req: dict, db: Session = Depends(get_db)):
    """Human-confirm OCR values and create receipt lines; this never posts stock."""
    actor = _principal(request)
    receipt = db.query(InwardReceipt).filter(InwardReceipt.id == receipt_id).with_for_update().first()
    if receipt is None:
        raise HTTPException(status_code=404, detail="Inward receipt not found")
    if receipt.status != "DRAFT":
        raise HTTPException(status_code=409, detail="Only an unreviewed OCR draft can be reviewed")
    lines = req.get("lines")
    if not isinstance(lines, list) or not lines:
        raise HTTPException(status_code=422, detail="At least one human-reviewed invoice line is required")
    for data in lines:
        if not isinstance(data, dict):
            raise HTTPException(status_code=422, detail="Each reviewed line must be an object")
        product_name = str(data.get("product_name", "")).strip()
        batch_number = str(data.get("batch_number", "")).strip()
        quantity = data.get("declared_quantity")
        if not product_name or not batch_number or not isinstance(quantity, int) or quantity <= 0:
            raise HTTPException(status_code=422, detail="Product, batch, and positive declared quantity are required")
        db.add(InwardReceiptLine(
            receipt_id=receipt.id,
            product_name=product_name,
            hsn_code=data.get("hsn_code"),
            batch_number=batch_number,
            mfg_date=data.get("mfg_date"),
            expiry_date=data.get("expiry_date"),
            declared_quantity=quantity,
            carton_count=data.get("carton_count"),
            location=data.get("location"),
            rate=data.get("rate"),
            mrp=data.get("mrp"),
            pack_size=data.get("pack_size"),
            review_status="REVIEWED",
        ))
    receipt.status = "REVIEWED"
    receipt.reviewed_by = actor["username"]
    receipt.reviewed_at = datetime.utcnow()
    db.commit()
    return {
        "status": "success",
        "receipt_id": receipt.id,
        "receipt_status": receipt.status,
        "reviewed_lines": len(lines),
        "stock_posted": False,
    }


@app.post("/api/inward/verify-carton-item")
def verify_carton_item(req: dict, request: Request, db: Session = Depends(get_db)):
    """Record a receiving operator's count for later independent checker verification."""
    actor = _principal(request)
    receipt_id = req.get("receipt_id")
    line_id = req.get("line_id")
    quantities = req.get("carton_quantities")
    location_name = req.get("allocated_space")
    reason = str(req.get("discrepancy_reason") or "").strip()
    if type(receipt_id) is not int or type(line_id) is not int:
        raise HTTPException(status_code=422, detail="receipt_id and line_id are required")
    if not isinstance(quantities, list) or not 1 <= len(quantities) <= 500 or any(type(q) is not int or q <= 0 or q > 2147483647 for q in quantities) or sum(quantities) > 2147483647:
        raise HTTPException(status_code=422, detail="Enter 1 to 500 positive whole-number quantities, one per physical carton")
    receipt = db.query(InwardReceipt).filter_by(id=receipt_id).with_for_update().first()
    line = db.query(InwardReceiptLine).filter_by(id=line_id, receipt_id=receipt_id).with_for_update().first()
    if receipt is None or line is None:
        raise HTTPException(status_code=404, detail="Reviewed receipt line not found")
    if receipt.status not in {"REVIEWED", "PHYSICAL_REVIEW"} or line.review_status != "REVIEWED" or line.counted_quantity is not None:
        raise HTTPException(status_code=409, detail="Line must be reviewed and not already counted")
    location = db.query(Location).filter(Location.name == location_name, Location.is_active.is_(True)).first()
    if location is None or location.floor.strip().lower() != "basement":
        raise HTTPException(status_code=422, detail="An active configured basement location is required for inward")
    quantity = sum(quantities)
    if quantity != line.declared_quantity and not reason:
        raise HTTPException(status_code=422, detail="A discrepancy reason is required when physical and invoice quantities differ")
    if len(reason) > 500:
        raise HTTPException(status_code=422, detail="Discrepancy reason is too long")
    line.counted_quantity = quantity
    line.counted_by = actor["username"]
    line.carton_count = len(quantities)
    line.location = location.name
    for q in quantities:
        db.add(InwardCartonDraft(line_id=line.id, quantity=q, qr_code=f"WMSQR:{uuid.uuid4()}"))
    db.add(StockLedger(action="INWARD_COUNT", quantity_changed=0, balance_after=0,
                       source_location="INWARD_BAY", destination_location=location.name,
                       reference_id=f"INWARD-{receipt.id}-LINE-{line.id}", operator=actor["username"],
                       notes=f"Invoice {line.declared_quantity}; physical count {quantity}; reason: {reason or 'no variance'}"))
    receipt.status = "PHYSICAL_REVIEW"
    db.commit()
    return {"status": "success", "receipt_id": receipt.id, "line_id": line.id,
            "discrepancy_approval": quantity != line.declared_quantity, "stock_posted": False}


@app.post("/api/inward/{receipt_id}/lines/{line_id}/recount")
def reset_inward_count(receipt_id: int, line_id: int, req: dict, request: Request, db: Session = Depends(get_db)):
    """Invalidate unposted draft QR identities before recording corrected carton counts."""
    actor = _principal(request)
    reason = str(req.get("reason") or "").strip()
    if not reason or len(reason) > 500:
        raise HTTPException(status_code=422, detail="A reason of 1-500 characters is required")
    receipt = db.query(InwardReceipt).filter_by(id=receipt_id).with_for_update().first()
    line = db.query(InwardReceiptLine).filter_by(id=line_id, receipt_id=receipt_id).with_for_update().first()
    if not receipt or not line:
        raise HTTPException(status_code=404, detail="Receipt line not found")
    if receipt.status != "PHYSICAL_REVIEW" or line.verified_quantity is not None or line.counted_quantity is None:
        raise HTTPException(status_code=409, detail="Only counted, unverified lines may be reset")
    drafts = db.query(InwardCartonDraft).filter_by(line_id=line_id).all()
    identifiers = [d.qr_code for d in drafts]
    if any(d.carton_id is not None for d in drafts):
        raise HTTPException(status_code=409, detail="Posted cartons cannot be reset")
    for draft in drafts:
        db.delete(draft)
    db.add(StockLedger(action="INWARD_RECOUNT_RESET", quantity_changed=0, balance_after=0,
                       reference_id=f"INWARD-{receipt_id}-LINE-{line_id}", operator=actor["username"],
                       notes=f"Reason: {reason}. Invalidated draft QR IDs: {', '.join(identifiers)}"))
    line.counted_quantity = None
    line.counted_by = None
    line.carton_count = None
    line.location = None
    db.commit()
    return {"status": "success", "invalidated_qr_count": len(identifiers)}


@app.post("/api/inward/{receipt_id}/post-grn")
def post_inward_grn(receipt_id: int, request: Request, db: Session = Depends(get_db)):
    """Commit verified receipt stock and matching ledger entries as one transaction."""
    actor = _principal(request)
    try:
        receipt = db.query(InwardReceipt).filter(InwardReceipt.id == receipt_id).with_for_update().first()
        if receipt is None:
            raise HTTPException(status_code=404, detail="Inward receipt not found")
        if receipt.verified_by and receipt.verified_by != actor["username"]:
            raise HTTPException(status_code=403, detail="Only the independent checker who verified the receipt may post GRN")
        if receipt.status != "PHYSICALLY_VERIFIED":
            raise HTTPException(status_code=409, detail="Receipt requires independent verification before GRN posting")
        lines = db.query(InwardReceiptLine).filter(InwardReceiptLine.receipt_id == receipt.id).with_for_update().all()
        if not lines or any(line.verified_quantity is None for line in lines):
            raise HTTPException(status_code=409, detail="Every reviewed receipt line must be independently verified")
        created_cartons = []
        for line in lines:
            if (
                line.verified_quantity != line.declared_quantity
                or line.verified_quantity != line.counted_quantity
            ):
                approval = db.query(ApprovalRequest).filter(
                    ApprovalRequest.reference_id == f"INWARD-{receipt.id}-LINE-{line.id}"
                ).order_by(ApprovalRequest.id.desc()).first()
                if approval is None or approval.status != "APPROVED":
                    raise HTTPException(status_code=409, detail="Quantity variance must be resolved by an authorized approval")
            product = db.query(Product).filter(Product.name == line.product_name).first()
            if product is None:
                raise HTTPException(status_code=409, detail=f"Product master missing for receipt line {line.id}")
            batch = db.query(Batch).filter(
                Batch.product_id == product.id,
                Batch.batch_number == line.batch_number,
            ).with_for_update().first()
            if batch is None:
                if not line.mfg_date or not line.expiry_date or line.rate is None or line.mrp is None:
                    raise HTTPException(status_code=422, detail=f"Batch dates, rate, and MRP are required for new batch {line.batch_number}")
                batch = Batch(
                    product_id=product.id,
                    batch_number=line.batch_number,
                    mfg_date=line.mfg_date,
                    expiry_date=line.expiry_date,
                    rate=line.rate,
                    mrp=line.mrp,
                    qc_status="RELEASED",
                )
                db.add(batch)
                db.flush()
            if _expiry_date(batch.expiry_date) != _expiry_date(line.expiry_date) or batch.mfg_date != line.mfg_date:
                raise HTTPException(status_code=409, detail=f"Batch {line.batch_number} dates conflict with existing batch master")
            if not _expiry_date(batch.expiry_date) or _expiry_date(batch.expiry_date) < date.today():
                raise HTTPException(status_code=409, detail=f"Batch {line.batch_number} expiry is invalid or expired")
            if batch.qc_status != "RELEASED" or batch.is_locked:
                raise HTTPException(status_code=409, detail=f"Batch {line.batch_number} is not eligible for GRN posting")
            location = db.query(Location).filter(
                Location.name == line.location,
                Location.is_active.is_(True),
            ).first()
            if location is None:
                raise HTTPException(status_code=422, detail=f"Configured active location is required for receipt line {line.id}")
            drafts = db.query(InwardCartonDraft).filter_by(line_id=line.id).order_by(InwardCartonDraft.id).all()
            if not drafts or len(drafts) != line.carton_count or sum(d.quantity for d in drafts) != line.verified_quantity:
                raise HTTPException(status_code=409, detail=f"Verified per-carton quantities required for line {line.id}; recount legacy drafts")
            for draft in drafts:
                carton_quantity = draft.quantity
                qr_code = draft.qr_code
                carton = Carton(
                    batch_id=batch.id,
                    epc=None,
                    barcode=None,
                    qr_code=qr_code,
                    location=location.name,
                    initial_quantity=carton_quantity,
                    current_quantity=carton_quantity,
                    is_sealed=True,
                    status="SEALED",
                )
                db.add(carton)
                db.flush()
                draft.carton_id = carton.id
                db.add(StockLedger(
                    carton_id=carton.id,
                    action="INWARD_GRN_CARTON",
                    quantity_changed=carton_quantity,
                    balance_after=carton_quantity,
                    source_location="UNLOADING_BAY",
                    destination_location=location.name,
                    reference_id=f"INWARD-{receipt.id}-LINE-{line.id}",
                    operator=actor["username"],
                    notes="GRN posted after OCR review and independent physical verification; QR identifier only",
                ))
                created_cartons.append({"id": carton.id, "qr_code": qr_code, "epc": None, "barcode": None})
        receipt.status = "POSTED"
        receipt.posted_by = actor["username"]
        receipt.posted_at = datetime.utcnow()
        db.commit()
        return {
            "status": "success",
            "receipt_id": receipt.id,
            "receipt_status": receipt.status,
            "cartons": created_cartons,
            "stock_posted": True,
            "rfid_encoded": False,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="GRN transaction failed; no stock was committed")


@app.post("/api/inward/physical-verification")
def physical_verification(req: dict, request: Request, db: Session = Depends(get_db)):
    """Independent checker attests the count; it does not create or alter stock."""
    actor = _principal(request)
    receipt_id = req.get("receipt_id")
    line_id = req.get("line_id")
    actual_qty = req.get("actual_quantity")
    expected_qty = req.get("expected_quantity")
    if not isinstance(receipt_id, int) or not isinstance(line_id, int):
        raise HTTPException(status_code=422, detail="receipt_id and line_id are required")
    if not isinstance(actual_qty, int) or actual_qty < 0:
        raise HTTPException(status_code=422, detail="actual_quantity must be a non-negative integer")
    try:
        receipt = db.query(InwardReceipt).filter(InwardReceipt.id == receipt_id).with_for_update().first()
        line = db.query(InwardReceiptLine).filter(
            InwardReceiptLine.id == line_id,
            InwardReceiptLine.receipt_id == receipt_id,
        ).with_for_update().first()
        if receipt is None or line is None:
            raise HTTPException(status_code=404, detail="Receipt line not found")
        if receipt.status not in {"REVIEWED", "PHYSICAL_REVIEW"} or line.counted_quantity is None:
            raise HTTPException(status_code=409, detail="Operator count must be recorded before independent verification")
        if actor["username"] in {receipt.reviewed_by, line.counted_by}:
            raise HTTPException(status_code=403, detail="Reviewer, counter, and independent checker must be different users")
        other_checker = db.query(InwardReceiptLine).filter(InwardReceiptLine.receipt_id == receipt_id,
            InwardReceiptLine.verified_by.isnot(None), InwardReceiptLine.verified_by != actor["username"]).first()
        if other_checker:
            raise HTTPException(status_code=409, detail="The same independent checker must check every line in this receipt")
        if expected_qty is not None and expected_qty != line.declared_quantity:
            raise HTTPException(status_code=409, detail="Expected quantity does not match the reviewed invoice quantity")
        drafts = db.query(InwardCartonDraft).filter_by(line_id=line.id).order_by(InwardCartonDraft.id).all()
        confirmed = req.get("carton_quantities")
        if not drafts or not isinstance(confirmed, list) or any(type(q) is not int for q in confirmed) or confirmed != [d.quantity for d in drafts]:
            raise HTTPException(status_code=409, detail="Checker must independently confirm every carton quantity; contact an administrator if it differs")
        if actual_qty != sum(confirmed):
            raise HTTPException(status_code=422, detail="Checker total must equal carton quantities")
        if line.verified_quantity is not None:
            raise HTTPException(status_code=409, detail="Line has already been independently verified")
        variance = actual_qty - line.declared_quantity
        counter_variance = actual_qty - line.counted_quantity
        line.verified_quantity = actual_qty
        line.verified_by = actor["username"]
        line.review_status = "CHECKED" if variance == 0 and counter_variance == 0 else "VARIANCE"
        all_lines = db.query(InwardReceiptLine).filter(InwardReceiptLine.receipt_id == receipt_id).all()
        all_checked = all(item.id == line.id or item.verified_quantity is not None for item in all_lines)
        if all_checked:
            receipt.status = "PHYSICALLY_VERIFIED"
            receipt.verified_by = actor["username"]
            receipt.verified_at = datetime.utcnow()
        else:
            receipt.status = "PHYSICAL_REVIEW"
        if variance != 0 or counter_variance != 0:
            db.add(ApprovalRequest(
                request_type="inward_quantity_variance",
                reference_id=f"INWARD-{receipt.id}-LINE-{line.id}",
                requested_by=actor["username"],
                status="PENDING",
                reason=(
                    f"Invoice quantity {line.declared_quantity}; receiving count {line.counted_quantity}; "
                    f"checker count {actual_qty}; invoice variance {variance}; counter variance {counter_variance}"
                ),
            ))
        db.add(StockLedger(
            action="INWARD_PHYSICAL_VERIFICATION",
            quantity_changed=0,
            balance_after=0,
            source_location="INWARD_BAY",
            destination_location="REVIEWED_DRAFT",
            reference_id=f"INWARD-{receipt.id}-LINE-{line.id}",
            operator=actor["username"],
            notes=(
                f"Independent check recorded. Invoice {line.declared_quantity}, receiving count "
                f"{line.counted_quantity}, checker count {actual_qty}, variance {variance}/{counter_variance}; GRN not posted."
            ),
        ))
        db.commit()
        return {
            "status": "success",
            "receipt_id": receipt.id,
            "line_id": line.id,
            "expected_qty": line.declared_quantity,
            "actual_qty": actual_qty,
            "variance": variance,
            "counter_variance": counter_variance,
            "receipt_status": receipt.status,
            "qc_hold_created": variance != 0 or counter_variance != 0,
            "stock_posted": False,
            "message": "Verification " + (
                "PASSED" if variance == 0 and counter_variance == 0
                else "FAILED - approval required before GRN"
            ),
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Physical verification failed")


# FEFO Batch Allocation Endpoint
@app.post("/api/batches/fefo-allocate")
def fefo_allocate(db: Session = Depends(get_db)):
    """FEFO (First Expiry, First Out) batch allocation for picking"""
    today = date.today()
    cartons = db.query(Carton).join(Batch).filter(
        Carton.current_quantity > 0,
        Batch.qc_status == "RELEASED",
        Batch.is_locked.is_(False),
    ).all()
    eligible = [carton for carton in cartons
                if _expiry_date(carton.batch.expiry_date) is not None
                and _expiry_date(carton.batch.expiry_date) >= today]
    eligible.sort(key=lambda carton: (_expiry_date(carton.batch.expiry_date), carton.id))
    allocation_plan = [{
        "carton_id": carton.id,
        "epc": carton.epc,
        "barcode": carton.barcode,
        "qr_code": carton.qr_code,
        "product_name": carton.batch.product.name if carton.batch.product else "Unknown",
        "batch_number": carton.batch.batch_number,
        "mfg_date": carton.batch.mfg_date,
        "expiry_date": carton.batch.expiry_date,
        "available_qty": carton.current_quantity,
        "location": carton.location,
        "priority": f"FEFO-{carton.batch.expiry_date}",
    } for carton in eligible]
    return {
        "status": "success",
        "fefo_order": allocation_plan,
        "total_cartons_considered": len(eligible),
        "message": "Eligible released, unlocked, unexpired batches sorted by parsed expiry date (FEFO)",
    }


# Picking Endpoints

@app.get("/api/orders/challan/{challan_number}")
def get_challan_order(challan_number: str, db: Session = Depends(get_db)):
    order = db.query(ChallanOrder).filter(ChallanOrder.challan_number == challan_number).first()
    if not order:
        raise HTTPException(status_code=404, detail="Challan order not found")

    items = []
    for item in order.items:
        items.append({
            "id": item.id,
            "product_name": item.product_name,
            "batch_number": item.batch_number,
            "required_qty": item.required_qty,
            "picked_qty": item.picked_qty,
            "packed_qty": item.packed_qty,
            "verification_status": item.verification_status,
            "pack_type": item.pick_type,
            "source_location": item.source_location,
            "is_completed": item.is_completed
        })

    return {
        "challan_number": order.challan_number,
        "customer_name": order.customer_name,
        "destination": order.destination,
        "status": order.status,
        "items": items
    }


@app.post("/api/orders/scan-pick")
def scan_pick_item(req: dict, request: Request, db: Session = Depends(get_db)):
    """Reserve FEFO stock and the matching ledger rows in one locked transaction."""
    actor = _principal(request)
    item_id = req.get("item_id")
    picked_qty = req.get("picked_quantity")
    idempotency_key = req.get("idempotency_key") or request.headers.get("Idempotency-Key")
    if not isinstance(item_id, int) or not isinstance(picked_qty, int) or picked_qty <= 0:
        raise HTTPException(status_code=422, detail="item_id and positive picked_quantity are required")
    if not isinstance(idempotency_key, str) or not idempotency_key.strip() or len(idempotency_key) > 120:
        raise HTTPException(status_code=422, detail="A unique Idempotency-Key is required for stock picks")
    key = f"pick:{actor['id']}:{idempotency_key.strip()}"
    prior = db.query(IdempotencyRecord).filter(IdempotencyRecord.key == key).first()
    if prior:
        if prior.operation != "scan-pick":
            raise HTTPException(status_code=409, detail="Idempotency key was already used for another operation")
        return json.loads(prior.response_json)

    try:
        db.add(IdempotencyRecord(key=key, user_id=actor["id"], operation="scan-pick"))
        db.flush()
        item = db.query(ChallanItem).filter(ChallanItem.id == item_id).with_for_update().first()
        if item is None:
            raise HTTPException(status_code=404, detail="Line item not found")
        if item.order.status not in {"PENDING", "PICKING"}:
            raise HTTPException(status_code=409, detail="Order is not open for picking")
        remaining = item.required_qty - item.picked_qty
        if picked_qty > remaining:
            raise HTTPException(status_code=409, detail="Pick quantity exceeds the remaining challan quantity")
        batch_query = db.query(Batch).filter(Batch.batch_number == item.batch_number)
        if item.batch_id:
            batch_query = batch_query.filter(Batch.id == item.batch_id)
        batch = batch_query.with_for_update().first()
        if batch is None:
            raise HTTPException(status_code=409, detail="Challan batch is not configured")
        if batch.qc_status != "RELEASED" or batch.is_locked:
            raise HTTPException(status_code=409, detail="Batch is locked or under QC hold")
        cartons = db.query(Carton).filter(
            Carton.batch_id == batch.id,
            Carton.current_quantity > 0,
            Carton.location == item.source_location,
        ).with_for_update().all()
        eligible = []
        today = date.today()
        for carton in cartons:
            expiry = _expiry_date(batch.expiry_date)
            if expiry is not None and expiry >= today:
                eligible.append(carton)
        eligible.sort(key=lambda carton: (_expiry_date(carton.batch.expiry_date), carton.id))
        if sum(carton.current_quantity for carton in eligible) < picked_qty:
            raise HTTPException(status_code=409, detail="Insufficient eligible stock at the challan source location")
        allocations = []
        remaining_to_allocate = picked_qty
        for carton in eligible:
            allocated = min(carton.current_quantity, remaining_to_allocate)
            if allocated:
                allocations.append((carton, allocated))
                remaining_to_allocate -= allocated
            if remaining_to_allocate == 0:
                break

        for carton, allocated in allocations:
            carton.current_quantity -= allocated
            if carton.current_quantity == 0:
                carton.is_sealed = False
                carton.status = "EMPTY"
            elif carton.current_quantity < carton.initial_quantity:
                carton.is_sealed = False
                carton.status = "OPEN"
            db.add(StockLedger(
                carton_id=carton.id,
                action="PICK_OUTWARD",
                quantity_changed=-allocated,
                balance_after=carton.current_quantity,
                source_location=carton.location,
                destination_location="OUTWARD_STAGING",
                reference_id=f"CHALLAN-{item.order.challan_number}-ITEM-{item.id}",
                operator=actor["username"],
                notes=f"FEFO pick of {allocated} units from batch {batch.batch_number}",
            ))
        item.picked_qty += picked_qty
        item.picked_by = actor["username"]
        item.is_completed = item.picked_qty >= item.required_qty
        item.verification_status = "PENDING"
        item.order.status = "PICKING"
        pick_type = "CARTON" if all(carton.is_sealed for carton, _ in allocations) else "PARTIAL"
        item.pick_type = pick_type
        response = {
            "status": "success",
            "item_id": item.id,
            "picked_qty": item.picked_qty,
            "required_qty": item.required_qty,
            "remaining": item.required_qty - item.picked_qty,
            "is_completed": item.is_completed,
            "pick_type": pick_type,
            "message": "Pick recorded successfully",
        }
        idempotency = db.query(IdempotencyRecord).filter(IdempotencyRecord.key == key).first()
        idempotency.response_json = json.dumps(response)
        db.commit()
        return response
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        # A concurrent duplicate key must not retry the stock mutation.
        prior = db.query(IdempotencyRecord).filter(IdempotencyRecord.key == key).first()
        if prior and prior.response_json:
            return json.loads(prior.response_json)
        raise HTTPException(status_code=409, detail="Pick transaction conflicted; retry with the same idempotency key")


@app.post("/api/orders/pick-confirm")
def pick_confirm(req: dict, request: Request, db: Session = Depends(get_db)):
    """Checker attestation is distinct from picking and never changes stock a second time."""
    actor = _principal(request)
    item_id = req.get("item_id")
    confirmed_qty = req.get("confirmed_quantity")
    if not isinstance(item_id, int) or not isinstance(confirmed_qty, int) or confirmed_qty < 0:
        raise HTTPException(status_code=422, detail="item_id and non-negative confirmed_quantity are required")
    item = db.query(ChallanItem).filter(ChallanItem.id == item_id).with_for_update().first()
    if item is None:
        raise HTTPException(status_code=404, detail="Line item not found")
    if item.picked_by is None:
        raise HTTPException(status_code=409, detail="The line has no recorded picker")
    if item.picked_by == actor["username"]:
        raise HTTPException(status_code=403, detail="Picker and checker must be different users")
    if confirmed_qty != item.picked_qty:
        item.verification_status = "FAILED"
        db.add(StockLedger(
            action="VERIFICATION_FAILED",
            quantity_changed=0,
            balance_after=0,
            source_location="PICKING_STATION",
            destination_location="PICK_REVIEW",
            reference_id=f"CHALLAN-{item.order.challan_number}-ITEM-{item.id}",
            operator=actor["username"],
            notes=f"Checker reported {confirmed_qty}; recorded pick is {item.picked_qty}. No stock mutation.",
        ))
        db.commit()
        return JSONResponse(status_code=409, content={
            "status": "error",
            "item_id": item.id,
            "picked_qty": item.picked_qty,
            "required_qty": item.required_qty,
            "confirmation_status": "FAILED",
        })
    item.verification_status = "PASSED"
    item.is_completed = item.picked_qty >= item.required_qty
    db.add(StockLedger(
        action="PICK_CONFIRMED",
        quantity_changed=0,
        balance_after=item.required_qty - item.picked_qty,
        source_location="PICKING_STATION",
        destination_location="PACKING_STATION",
        reference_id=f"CHALLAN-{item.order.challan_number}-ITEM-{item.id}",
        operator=actor["username"],
        notes=f"Independent checker confirmed {item.picked_qty} units; stock was already reserved by the picker.",
    ))
    db.commit()
    return {
        "status": "success",
        "item_id": item.id,
        "picked_qty": item.picked_qty,
        "required_qty": item.required_qty,
        "is_completed": item.is_completed,
        "confirmation_status": "PASSED",
    }


# Packing Endpoints

@app.post("/api/packing/pack-order")
def pack_order(req: dict, request: Request, db: Session = Depends(get_db)):
    """Pack only checker-approved picked units; packing does not deduct stock again."""
    actor = _principal(request)
    challan_number = str(req.get("challan_number", "")).strip()
    packed_items = req.get("packed_items")
    if not challan_number or not isinstance(packed_items, list) or not packed_items:
        raise HTTPException(status_code=422, detail="challan_number and packed_items are required")
    try:
        order = db.query(ChallanOrder).filter(
            ChallanOrder.challan_number == challan_number
        ).with_for_update().first()
        if order is None:
            raise HTTPException(status_code=404, detail="Challan order not found")
        packed_details = []
        total_packed = 0
        for pack_item in packed_items:
            if not isinstance(pack_item, dict):
                raise HTTPException(status_code=422, detail="Each packed item must be an object")
            item_id, qty = pack_item.get("item_id"), pack_item.get("qty")
            if not isinstance(item_id, int) or not isinstance(qty, int) or qty <= 0:
                raise HTTPException(status_code=422, detail="Packed item requires item_id and positive qty")
            item = db.query(ChallanItem).filter(
                ChallanItem.id == item_id,
                ChallanItem.order_id == order.id,
            ).with_for_update().first()
            if item is None:
                raise HTTPException(status_code=404, detail="Challan line item not found")
            if item.verification_status != "PASSED":
                raise HTTPException(status_code=409, detail="Independent checker must approve the pick before packing")
            packable = item.picked_qty - item.packed_qty
            if qty > packable:
                raise HTTPException(status_code=409, detail="Packed quantity exceeds verified picked quantity")
            item.packed_qty += qty
            total_packed += qty
            db.add(StockLedger(
                action="PACKED",
                quantity_changed=0,
                balance_after=item.required_qty - item.packed_qty,
                source_location="PICKING_STATION",
                destination_location="DISPATCH_STAGING",
                reference_id=f"CHALLAN-{challan_number}-ITEM-{item.id}",
                operator=actor["username"],
                notes=f"Packed {qty} previously picked and checker-approved units; no additional stock deduction.",
            ))
            packed_details.append({
                "item_id": item.id,
                "product_name": item.product_name,
                "batch_number": item.batch_number,
                "packed_qty": item.packed_qty,
                "required_qty": item.required_qty,
                "carton_id": pack_item.get("carton_id"),
            })
        if all(line.packed_qty >= line.required_qty for line in order.items):
            order.status = "PACKED"
        db.commit()
        return {
            "status": "success",
            "challan_number": challan_number,
            "total_packed": total_packed,
            "packed_details": packed_details,
            "order_status": order.status,
            "message": f"Order {challan_number} packed successfully",
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Packing transaction failed")


# Dispatch & Challan Endpoints

@app.get("/api/dispatch/prepare-dispatch")
def preview_dispatch(challan_number: str = Query(...), db: Session = Depends(get_db)):
    order = db.query(ChallanOrder).filter(ChallanOrder.challan_number == challan_number).first()
    if order is None:
        raise HTTPException(status_code=404, detail="Challan order not found")
    all_items_ready = bool(order.items) and all(
        item.packed_qty >= item.required_qty and item.verification_status == "PASSED"
        for item in order.items
    )
    return {
        "status": "success",
        "challan_number": challan_number,
        "order_status": order.status,
        "all_items_ready": all_items_ready,
        "message": "Dispatch preview only; use POST after review to prepare dispatch.",
    }


@app.post("/api/dispatch/prepare-dispatch")
def prepare_dispatch(req: dict, request: Request, db: Session = Depends(get_db)):
    """Prepare order for dispatch with verification"""
    actor = _principal(request)
    challan_number = str(req.get("challan_number", "")).strip()
    order = db.query(ChallanOrder).filter(
        ChallanOrder.challan_number == challan_number
    ).with_for_update().first()
    if order is None:
        raise HTTPException(status_code=404, detail="Challan order not found")
    all_items_ready = bool(order.items) and all(
        item.packed_qty >= item.required_qty and item.verification_status == "PASSED"
        for item in order.items
    )
    if not all_items_ready:
        raise HTTPException(status_code=409, detail="Every line must be independently checked and fully packed")
    order.status = "VERIFIED"
    db.add(StockLedger(
        action="DISPATCH_VERIFIED",
        quantity_changed=0,
        balance_after=0,
        source_location="PACKING_STATION",
        destination_location="DISPATCH_READY",
        reference_id=f"CHALLAN-{challan_number}",
        operator=actor["username"],
        notes=f"Dispatch prepared after checking all {len(order.items)} packed lines.",
    ))
    db.commit()
    return {
        "status": "success",
        "challan_number": challan_number,
        "status": order.status,
        "all_items_ready": all_items_ready,
        "message": f"Dispatch preparation complete for {challan_number}",
    }


@app.post("/api/dispatch/confirm-dispatch")
def confirm_dispatch(req: dict, request: Request, db: Session = Depends(get_db)):
    actor = _principal(request)
    challan_number = str(req.get("challan_number", "")).strip()
    order = db.query(ChallanOrder).filter(
        ChallanOrder.challan_number == challan_number
    ).with_for_update().first()
    if order is None:
        raise HTTPException(status_code=404, detail="Challan order not found")
    if order.status != "VERIFIED":
        raise HTTPException(status_code=409, detail="Only a dispatch-verified challan can be dispatched")
    order.status = "DISPATCHED"
    db.add(StockLedger(
        action="DISPATCH_OUTWARD",
        quantity_changed=0,
        balance_after=0,
        source_location="DISPATCH_READY",
        destination_location="CUSTOMER",
        reference_id=f"CHALLAN-{challan_number}",
        operator=actor["username"],
        notes="Dispatch confirmed by authenticated principal.",
    ))
    db.commit()
    return {"status": "success", "challan_number": challan_number, "order_status": order.status}


@app.post("/api/dispatch/generate-challan-pdf")
def generate_challan_pdf(req: dict, request: Request, db: Session = Depends(get_db)):
    """Generate PDF challan for dispatched order"""
    actor = _principal(request)
    try:
        challan_number = req.get("challan_number", "")
        order = db.query(ChallanOrder).filter(ChallanOrder.challan_number == challan_number).first()

        if not order:
            raise HTTPException(status_code=404, detail="Challan order not found")
        if order.status not in {"VERIFIED", "DISPATCHED"}:
            raise HTTPException(status_code=409, detail="Challan PDF is available only after dispatch verification")

        # Create PDF using reportlab
        buffer = io.BytesIO()
        p = canvas.Canvas(buffer, pagesize=A4)
        width, height = A4

        # Title
        p.setFont("Helvetica-Bold", 16)
        p.drawString(50, height - 50, "CARE FORMULATION LABS PVT. LTD.")
        p.setFont("Helvetica", 10)
        p.drawString(50, height - 65, "CHALLAN / DELIVERY NOTE")

        # Challan details
        p.setFont("Helvetica", 9)
        p.drawString(50, height - 90, f"Challan No: {order.challan_number}")
        p.drawString(50, height - 100, f"Date: {datetime.utcnow().strftime('%d-%m-%Y')}")
        p.drawString(50, height - 110, f"Customer: {order.customer_name}")
        p.drawString(50, height - 120, f"Destination: {order.destination}")

        # Items table header
        y = height - 140
        p.setFont("Helvetica-Bold", 8)
        p.setFillColorRGB(0.8, 0.8, 0.8)
        p.rect(50, y, 500, 12)
        p.setFillColorRGB(0, 0, 0)

        p.setFont("Helvetica", 8)
        p.drawString(50, y + 2, "Item")
        p.drawString(100, y + 2, "Product")
        p.drawString(200, y + 2, "Batch")
        p.drawString(300, y + 2, "Qty Packed")
        p.drawString(400, y + 2, "Rate")
        p.drawString(480, y + 2, "Amount")

        # Items rows
        p.setFont("Helvetica", 7.5)
        row_y = y - 15
        total_amount = 0

        for i, item in enumerate(order.items):
            if i >= 30:  # Limit rows
                break
            p.drawString(50, row_y - (i * 15), str(i + 1))
            p.drawString(100, row_y - (i * 15), item.product_name[:30] if item.product_name else "")
            p.drawString(200, row_y - (i * 15), item.batch_number if item.batch_number else "")
            p.drawString(300, row_y - (i * 15), str(item.packed_qty) if item.packed_qty else "0")
            p.drawString(400, row_y - (i * 15), str(item.rate) if item.rate else "0.00")
            amount = (item.rate or 0) * (item.packed_qty or 0)
            total_amount += amount
            p.drawString(480, row_y - (i * 15), f"{amount:.2f}")

        p.drawString(50, 50, f"Total Amount: ₹{total_amount:.2f}")

        p.showPage()
        p.save()

        pdf_data = buffer.getvalue()
        b64_pdf = base64.b64encode(pdf_data).decode('utf-8')

        # Create audit log
        log = StockLedger(
            action="CHALLAN_PDF_GENERATED",
            quantity_changed=0,
            balance_after=0,
            source_location="DISPATCH_STAGING",
            destination_location="DISPATCHED",
            reference_id=f"CHALLAN-{challan_number}-PDF",
            operator=actor["username"],
            notes=f"PDF challan generated for {challan_number}"
        )
        db.add(log)
        db.commit()

        return {
            "status": "success",
            "challan_number": challan_number,
            "pdf_base64": b64_pdf,
            "message": "PDF challan generated successfully"
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


# Batches & FEFO Endpoints

@app.get("/api/batches")
@app.get("/api/inventory/batches")
def get_batches(db: Session = Depends(get_db)):
    batches = db.query(Batch).all()
    return [
        {
            "id": b.id,
            "product_name": b.product.name if b.product else "Unknown",
            "batch_number": b.batch_number,
            "mfg_date": b.mfg_date,
            "expiry_date": b.expiry_date,
            "mrp": b.mrp,
            "rate": b.rate,
            "qc_status": b.qc_status,
            "packing_conversion": b.packing_conversion
        }
        for b in batches
    ]


@app.post("/api/batches/qc-hold")
def qc_hold_batch(req: dict, request: Request, db: Session = Depends(get_db)):
    """Place batch on QC hold"""
    actor = _principal(request)
    try:
        batch_number = req.get("batch_number", "")
        reason = req.get("reason", "QC hold requested")

        batch = db.query(Batch).filter(Batch.batch_number == batch_number).with_for_update().first()
        if not batch:
            raise HTTPException(status_code=404, detail="Batch not found")

        batch.qc_status = "QC_HOLD"
        batch.is_locked = True
        batch.lock_reason = reason

        qc_hold = QCHold(
            carton_id=None,
            batch_id=batch.id,
            challan_item_id=None,
            reason=reason,
            raised_by=actor["username"],
            status="ACTIVE"
        )
        db.add(qc_hold)
        log = StockLedger(
            action="QC_HOLD",
            quantity_changed=0,
            balance_after=0,
            source_location="STORAGE",
            destination_location="QC_HOLD",
            reference_id=f"QC-{batch_number}",
            operator=actor["username"],
            notes=f"Batch {batch_number} placed on QC hold. Reason: {reason}",
        )
        db.add(log)

        db.commit()

        return {
            "status": "success",
            "batch_number": batch_number,
            "qc_status": batch.qc_status,
            "message": f"Batch {batch_number} placed on QC hold"
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/batches/qc-release")
def qc_release_batch(req: dict, request: Request, db: Session = Depends(get_db)):
    """Release batch from QC hold"""
    actor = _principal(request)
    try:
        batch_number = req.get("batch_number", "")

        batch = db.query(Batch).filter(Batch.batch_number == batch_number).with_for_update().first()
        if not batch:
            raise HTTPException(status_code=404, detail="Batch not found")

        batch.qc_status = "RELEASED"
        batch.is_locked = False
        batch.lock_reason = None

        qc_holds = db.query(QCHold).filter(
            QCHold.batch_id == batch.id,
            QCHold.status == "ACTIVE",
        ).all()
        for qc in qc_holds:
            qc.status = "RELEASED"
            qc.resolved_by = actor["username"]
            qc.resolved_at = datetime.utcnow()

        log = StockLedger(
            action="QC_RELEASE",
            quantity_changed=0,
            balance_after=0,
            source_location="QC_HOLD",
            destination_location="STORAGE",
            reference_id=f"QC-{batch_number}",
            operator=actor["username"],
            notes=f"Batch {batch_number} released from QC hold by {actor['username']}",
        )
        db.add(log)

        db.commit()

        return {
            "status": "success",
            "batch_number": batch_number,
            "qc_status": batch.qc_status,
            "message": f"Batch {batch_number} released from QC hold"
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


# Approval Request Endpoints

@app.post("/api/approvals/create")
def create_approval(req: dict, request: Request, db: Session = Depends(get_db)):
    """Create approval request for discrepancies"""
    actor = _principal(request)
    try:
        request_type = str(req.get("request_type", "")).strip()
        reference_id = str(req.get("reference_id", "")).strip()
        reason = str(req.get("reason", "")).strip()
        if not request_type or not reason:
            raise HTTPException(status_code=422, detail="request_type and reason are required")

        approval = ApprovalRequest(
            request_type=request_type,
            reference_id=reference_id,
            requested_by=actor["username"],
            status="PENDING",
            reason=reason
        )
        db.add(approval)
        db.commit()

        return {
            "status": "success",
            "approval_id": approval.id,
            "status": approval.status,
            "message": f"Approval request {approval.id} created"
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/approvals/pending")
def get_pending_approvals(db: Session = Depends(get_db)):
    """Get pending approval requests"""
    approvals = db.query(ApprovalRequest).filter(ApprovalRequest.status == "PENDING").all()
    return [
        {
            "id": a.id,
            "request_type": a.request_type,
            "reference_id": a.reference_id,
            "requested_by": a.requested_by,
            "status": a.status,
            "reason": a.reason,
            "created_at": a.created_at.strftime("%Y-%m-%d %H:%M:%S")
        }
        for a in approvals
    ]


@app.post("/api/approvals/approve")
def approve_request(req: dict, request: Request, db: Session = Depends(get_db)):
    """Approve or reject approval request"""
    actor = _principal(request)
    try:
        approval_id = req.get("approval_id")
        action = req.get("action", "approve")  # "approve" or "reject"
        if action not in {"approve", "reject"}:
            raise HTTPException(status_code=422, detail="action must be approve or reject")

        approval = db.query(ApprovalRequest).filter(
            ApprovalRequest.id == approval_id,
            ApprovalRequest.status == "PENDING",
        ).with_for_update().first()
        if not approval:
            raise HTTPException(status_code=404, detail="Pending approval request not found")
        if approval.requested_by == actor["username"]:
            raise HTTPException(status_code=403, detail="Approval requester cannot approve their own request")

        if action == "approve":
            approval.status = "APPROVED"
            approval.approved_by = actor["username"]
            approval.resolved_at = datetime.utcnow()

            # Create audit log
            log = StockLedger(
                action="APPROVAL_APPROVED",
                quantity_changed=0,
                balance_after=0,
                source_location="APPROVAL_GATE",
                destination_location="PROCEED",
                reference_id=f"APPROVAL-{approval_id}",
                operator=actor["username"],
                notes=f"Approval {approval_id} approved by authenticated principal for {approval.request_type}"
            )
            db.add(log)
        else:
            approval.status = "REJECTED"
            approval.approved_by = actor["username"]
            approval.resolved_at = datetime.utcnow()

            # Create audit log
            log = StockLedger(
                action="APPROVAL_REJECTED",
                quantity_changed=0,
                balance_after=0,
                source_location="APPROVAL_GATE",
                destination_location="REJECTED",
                reference_id=f"APPROVAL-{approval_id}",
                operator=actor["username"],
                notes=f"Approval {approval_id} rejected by authenticated principal for {approval.request_type}"
            )
            db.add(log)

        db.commit()

        return {
            "status": "success",
            "approval_id": approval_id,
            "status": approval.status,
            "message": f"Approval {approval_id} {action}d"
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


# Returns & Transfers Endpoints

@app.post("/api/returns/create-return")
def create_return(req: dict, request: Request, db: Session = Depends(get_db)):
    """Record a return for inspection without prematurely adding it to available stock."""
    actor = _principal(request)
    try:
        challan_number = req.get("challan_number", "")
        return_qty = req.get("return_qty", 0)
        return_reason = str(req.get("return_reason", "")).strip()
        if not isinstance(return_qty, int) or return_qty <= 0 or not return_reason:
            raise HTTPException(status_code=422, detail="Positive return_qty and return_reason are required")

        order = db.query(ChallanOrder).filter(ChallanOrder.challan_number == challan_number).first()
        if not order:
            raise HTTPException(status_code=404, detail="Challan order not found")
        if order.status not in {"DISPATCHED", "CLOSED"}:
            raise HTTPException(status_code=409, detail="Only dispatched challans can have a customer return")
        returned = StockReturn(
            challan_id=order.id,
            quantity=return_qty,
            reason=return_reason,
            status="RECEIVED_PENDING_QC",
            received_by=actor["username"],
        )
        db.add(returned)
        db.flush()
        approval = ApprovalRequest(
            request_type="customer_return_inspection",
            reference_id=f"RETURN-{returned.id}",
            requested_by=actor["username"],
            status="PENDING",
            reason=return_reason,
        )
        db.add(approval)
        log = StockLedger(
            action="CUSTOMER_RETURN_PENDING",
            quantity_changed=0,
            balance_after=0,
            source_location="CUSTOMER",
            destination_location="RETURN_PROCESSING",
            reference_id=f"RETURN-{returned.id}",
            operator=actor["username"],
            notes=f"Customer return of {return_qty} units awaits QC; available stock unchanged.",
        )
        db.add(log)
        db.commit()

        return {
            "status": "success",
            "challan_number": challan_number,
            "return_id": returned.id,
            "return_qty": return_qty,
            "status": returned.status,
            "message": f"Return recorded for inspection for {challan_number}",
        }
    except HTTPException:
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


# Non-Stock Invoice Endpoints

@app.post("/api/invoice/non-stock")
def add_non_stock_invoice(req: dict, request: Request, db: Session = Depends(get_db)):
    """Add non-stock invoice line (freight, insurance, etc.)"""
    actor = _principal(request)
    try:
        description = req.get("description", "")
        hsn = req.get("hsn", "996519")
        amount = req.get("amount", 0.0)
        exclusion_reason = req.get("exclusion_reason", "")
        rule_used = req.get("rule_used", "")

        line = NonStockInvoiceLine(
            description=description,
            hsn=hsn,
            amount=amount,
            exclusion_reason=exclusion_reason,
            rule_used=rule_used,
            reviewer=actor["username"],
            reviewed_at=datetime.utcnow(),
        )
        db.add(line)
        db.commit()

        return {
            "status": "success",
            "line_id": line.id,
            "message": "Non-stock invoice line added"
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


# System Settings Endpoints

@app.get("/api/settings")
def get_settings(db: Session = Depends(get_db)):
    settings = db.query(SystemSetting).all()
    return {
        setting.key: setting.value
        for setting in settings
        if not any(term in setting.key.lower() for term in ("secret", "password", "token", "database_url", "credential"))
    }


@app.post("/api/settings")
def update_setting(req: dict, request: Request, db: Session = Depends(get_db)):
    """Update system setting"""
    actor = _principal(request)
    try:
        key = req.get("key", "")
        value = req.get("value", "")

        setting = db.query(SystemSetting).filter(SystemSetting.key == key).first()
        if not setting:
            setting = SystemSetting(key=key, value=value)
            db.add(setting)
        else:
            setting.value = value
            setting.updated_at = datetime.utcnow()
        setting.updated_by = actor["username"]

        db.commit()

        return {
            "status": "success",
            "message": f"Setting {key} updated"
        }
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


# OCR Invoice Endpoint (alternative)

@app.post("/api/ocr/process")
async def process_ocr_document(file: UploadFile = File(...)):
    """Extract native text or OCR from an image, PDF, or DOCX document."""
    try:
        content = await file.read(MAX_DOCUMENT_BYTES + 1)
        if len(content) > MAX_DOCUMENT_BYTES:
            raise HTTPException(status_code=413, detail="Document exceeds the 20 MiB limit")
        extracted = extract_document_text(content, file.filename or "")
        return {
            "status": "success",
            "extracted_text": extracted["text"],
            "file_type": extracted["file_type"],
            "method": extracted["method"],
            "pages": extracted["pages"],
            "message": "Document text extraction complete",
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Could not process OCR document")
        raise HTTPException(status_code=500, detail="Document OCR could not be completed")


# Health check

@app.get("/api/health")
def health_check():
    try:
        init_db()
    except Exception:
        return JSONResponse(status_code=503, content={
            "status": "unavailable",
            "service": "Pharma WMS API",
            "version": "2.0.0",
        })
    return {
        "status": "healthy",
        "service": "Pharma WMS API",
        "version": "2.0.0"
    }