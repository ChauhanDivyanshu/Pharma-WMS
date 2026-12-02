import json
import io
import os
import shutil
import tempfile
import unittest
import re
import zipfile
from unittest.mock import patch


_test_dir = tempfile.TemporaryDirectory(prefix="pharma-wms-tests-")
_db_path = os.path.join(_test_dir.name, "wms.sqlite").replace("\\", "/")
os.environ["WMS_ENV"] = "test"
os.environ["DATABASE_URL"] = f"sqlite:///{_db_path}"
os.environ["JWT_SECRET"] = "test-only-" + ("z" * 48)
os.environ["CORS_ALLOWLIST"] = "http://testserver,app://pharma-wms"
os.environ["ROLE_PERMISSIONS_JSON"] = json.dumps({
    "operator": ["inward:review", "inward:verify", "inward:post-grn"],
    "admin": [
        "inward:check", "inward:post-grn", "picking:check", "picking:pack",
        "inventory:transfer", "batches:qc",
    ],
    "superadmin": ["approvals:read", "approvals:write", "inward:post-grn"],
})

from fastapi.testclient import TestClient
from sqlalchemy import text
from PIL import Image

from database import (
    ApprovalRequest, Base, Batch, Carton, ChallanItem, ChallanOrder, InwardReceipt,
    Location, Product, SCHEMA_REVISION, SessionLocal, StockLedger, configure_database, engine,
)
from main import app, extract_document_text, parse_mask_invoice_text, _permission_for
from runtime_config import load_database_url, load_runtime_settings, parse_cors_origins
from security import create_access_token, decode_access_token, hash_password, verify_password

_TEST_PASSWORD_HASH = hash_password("Correct horse battery staple!")

def tearDownModule():
    db_module = __import__("database")
    db_module.dispose_database()
    if db_module.engine is not None:
        db_module.engine.dispose()
        db_module.engine = None
    _test_dir.cleanup()


def _insert_user(username, role):
    db = SessionLocal()
    try:
        user = __import__("database").User(
            username=username,
            hashed_password=_TEST_PASSWORD_HASH,
            role=role,
            full_name=username.title(),
            facility=None,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user.id
    finally:
        db.close()


class ConfigurationAndTokenTests(unittest.TestCase):
    def test_database_url_is_explicit_and_production_rejects_sqlite(self):
        with self.assertRaisesRegex(ValueError, "DATABASE_URL is required"):
            load_database_url({"WMS_ENV": "production"})
        with self.assertRaisesRegex(ValueError, "SQLite is development/test only"):
            load_database_url({"WMS_ENV": "production", "DATABASE_URL": "sqlite:///local.db"})
        development_url, development_mode = load_database_url({"WMS_ENV": "development"})
        self.assertEqual(development_mode, "development")
        self.assertTrue(development_url.startswith("sqlite:///"))
        self.assertTrue(development_url.endswith("/backend/pharma_wms_development.db"))
        self.assertNotIn("pharma_wms.db", development_url)
        development_settings = load_runtime_settings({
            "WMS_ENV": "development",
            "JWT_SECRET": "local-dev-only-" + ("x" * 48),
            "CORS_ALLOWLIST": "http://localhost:3000",
        })
        self.assertEqual(development_settings.mode, "development")
        self.assertEqual(development_settings.database_url, development_url)
        with self.assertRaisesRegex(ValueError, "WMS_ENV=test"):
            load_database_url({"WMS_ENV": "test"})
        self.assertEqual(
            load_database_url({"WMS_ENV": "development", "DATABASE_URL": "sqlite:///local.db"})[0],
            "sqlite:///local.db",
        )
        self.assertEqual(
            load_database_url({
                "WMS_ENV": "production",
                "DATABASE_URL": "postgresql://db.example/wms",
            })[0],
            "postgresql+psycopg://db.example/wms",
        )

    def test_cors_is_exact_and_jwt_secret_is_required(self):
        self.assertEqual(parse_cors_origins("https://wms.example,app://pharma-wms"),
                         ("https://wms.example", "app://pharma-wms"))
        with self.assertRaises(ValueError):
            parse_cors_origins("*")
        with self.assertRaises(ValueError):
            parse_cors_origins("https://wms.example/path")
        invalid = {
            "WMS_ENV": "test",
            "DATABASE_URL": "sqlite://",
            "JWT_SECRET": "short",
            "CORS_ALLOWLIST": "http://testserver",
        }
        with self.assertRaisesRegex(ValueError, "JWT_SECRET"):
            load_runtime_settings(invalid)

    def test_pbkdf2_password_and_signed_token(self):
        encoded = hash_password("Correct horse battery staple!")
        self.assertTrue(verify_password("Correct horse battery staple!", encoded))
        self.assertFalse(verify_password("wrong password", encoded))
        self.assertFalse(verify_password("password123", "password123"))
        token, _ = create_access_token(7, "picker", 0, os.environ["JWT_SECRET"])
        self.assertEqual(decode_access_token(token, os.environ["JWT_SECRET"])["sub"], "7")
        with self.assertRaises(ValueError):
            decode_access_token(token + "x", os.environ["JWT_SECRET"])


class BackendWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        configure_database(os.environ["DATABASE_URL"])

    def setUp(self):
        db_module = __import__("database")
        Base.metadata.drop_all(bind=db_module.engine)
        Base.metadata.create_all(bind=db_module.engine)
        with db_module.engine.begin() as connection:
            connection.execute(text("DROP TABLE IF EXISTS alembic_version"))
            connection.execute(text("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL)"))
            connection.execute(text("INSERT INTO alembic_version (version_num) VALUES (:revision)"),
                               {"revision": SCHEMA_REVISION})
        _insert_user("operator", "operator")
        _insert_user("admin", "admin")
        _insert_user("superadmin", "superadmin")
        _insert_user("picker", "picker")
        _insert_user("packer", "packer")
        _insert_user("dispatcher", "dispatcher")

    def _login(self, client, username):
        result = client.post("/api/auth/login", json={
            "username": username,
            "password": "Correct horse battery staple!",
        })
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()["access_token"]

    def test_login_rejects_arbitrary_users_and_protects_routes_by_default(self):
        with TestClient(app) as client:
            self.assertEqual(client.post("/api/auth/login", json={
                "username": "not-a-user", "password": "anything at all",
            }).status_code, 401)
            self.assertEqual(client.get("/api/inventory/items").status_code, 401)
            operator_token = self._login(client, "operator")
            wrong_role = client.post("/api/auth/login", json={
                "username": "operator",
                "password": "Correct horse battery staple!",
                "selected_role": "admin",
            })
            self.assertEqual(wrong_role.status_code, 403)
            selected_role = client.post("/api/auth/login", json={
                "username": "operator",
                "password": "Correct horse battery staple!",
                "selected_role": "operator",
            })
            self.assertEqual(selected_role.status_code, 200)
            self.assertEqual(client.get(
                "/api/locations",
                headers={"Authorization": f"Bearer {operator_token}"},
            ).status_code, 403)
            self.assertEqual(client.get(
                "/api/inventory/items",
                headers={"Authorization": f"Bearer {operator_token}"},
            ).status_code, 403)
            packer_token = self._login(client, "packer")
            packer_headers = {"Authorization": f"Bearer {packer_token}"}
            self.assertEqual(client.get(
                "/api/orders/challan/NO-ORDER",
                headers=packer_headers,
            ).status_code, 404)
            self.assertEqual(client.post(
                "/api/packing/pack-order",
                headers=packer_headers,
                json={"challan_number": "NO-ORDER", "packed_items": [{"item_id": 1, "qty": 1}]},
            ).status_code, 404)
            dispatcher_token = self._login(client, "dispatcher")
            self.assertEqual(client.post(
                "/api/orders/scan-pick",
                headers={"Authorization": f"Bearer {dispatcher_token}"},
                json={
                    "item_id": 1,
                    "picked_quantity": 1,
                    "idempotency_key": "dispatcher-no-pick-access",
                },
            ).status_code, 403)
            self.assertEqual(client.get(
                "/api/dispatch/prepare-dispatch?challan_number=NO-ORDER",
                headers={"Authorization": f"Bearer {dispatcher_token}"},
            ).status_code, 404)
            token_parts = operator_token.split(".")
            token_parts[2] = ("A" if token_parts[2][0] != "A" else "B") + token_parts[2][1:]
            malformed = ".".join(token_parts)
            self.assertEqual(client.get(
                "/api/inventory/items",
                headers={"Authorization": f"Bearer {malformed}"},
            ).status_code, 401)

    def test_every_api_route_is_authenticated_and_has_a_permission_policy(self):
        protected_failures = []
        unmapped_failures = []
        with TestClient(app) as client:
            for route in app.routes:
                path = getattr(route, "path", "")
                methods = getattr(route, "methods", set()) or set()
                if not path.startswith("/api/"):
                    continue
                if path in {"/api/health", "/api/auth/login"}:
                    continue
                concrete_path = re.sub(r"\{[^}]+\}", "1", path)
                for method in sorted(methods - {"HEAD", "OPTIONS"}):
                    response = client.request(method, concrete_path)
                    if response.status_code != 401:
                        protected_failures.append((method, concrete_path, response.status_code))

            for route in app.routes:
                path = getattr(route, "path", "")
                methods = getattr(route, "methods", set()) or set()
                if not path.startswith("/api/"):
                    continue
                if path in {"/api/health", "/api/auth/login", "/api/auth/logout"}:
                    continue
                for method in sorted(methods - {"HEAD", "OPTIONS"}):
                    concrete_path = re.sub(r"\{[^}]+\}", "1", path)
                    permission = _permission_for(method, concrete_path)
                    if permission == "UNMAPPED" or permission is None:
                        unmapped_failures.append((method, path, permission))

        self.assertEqual(protected_failures, [], f"Protected routes missing bearer enforcement: {protected_failures}")
        self.assertEqual(unmapped_failures, [], f"Routes missing default-deny policy: {unmapped_failures}")

    def test_cors_and_additive_contract_routes(self):
        db = SessionLocal()
        try:
            location = Location(name="F1-R1", floor="F1", rack_code="R1")
            db.add(location)
            order = ChallanOrder(challan_number="PREVIEW-01", customer_name="Customer")
            db.add(order)
            db.commit()
        finally:
            db.close()
        with TestClient(app) as client:
            allowed = client.get("/api/health", headers={"Origin": "app://pharma-wms"})
            denied = client.get("/api/health", headers={"Origin": "https://not-allowed.example"})
            self.assertEqual(allowed.status_code, 200)
            self.assertEqual(allowed.headers.get("access-control-allow-origin"), "app://pharma-wms")
            self.assertIsNone(denied.headers.get("access-control-allow-origin"))
            admin_token = self._login(client, "admin")
            admin_headers = {"Authorization": f"Bearer {admin_token}"}
            self.assertEqual(client.get("/api/inventory/stats", headers=admin_headers).status_code, 200)
            self.assertEqual(client.get("/api/inventory/batches", headers=admin_headers).status_code, 200)
            self.assertEqual(client.get("/api/locations", headers=admin_headers).status_code, 200)
            self.assertEqual(client.get(
                "/api/dispatch/prepare-dispatch?challan_number=PREVIEW-01",
                headers=admin_headers,
            ).status_code, 200)
            self.assertEqual(client.get("/api/settings", headers=admin_headers).status_code, 403)
            auditor_token = self._login(client, "superadmin")
            self.assertEqual(client.get(
                "/api/audit/logs",
                headers={"Authorization": f"Bearer {auditor_token}"},
            ).status_code, 200)

    def test_transfer_requires_configured_locations_and_replays_idempotently(self):
        db = SessionLocal()
        try:
            product = Product(name="Transfer Product", sku="TR-01", hsn_code="3004")
            source = Location(name="F1-R1", floor="F1", rack_code="R1")
            destination = Location(name="F2-R2", floor="F2", rack_code="R2")
            db.add_all([product, source, destination])
            db.flush()
            batch = Batch(
                product_id=product.id, batch_number="TRB-01", mfg_date="2025-01-01",
                expiry_date="2030-01-01", qc_status="RELEASED", is_locked=False,
            )
            db.add(batch)
            db.flush()
            carton = Carton(
                batch_id=batch.id, location=source.name, initial_quantity=100,
                current_quantity=100, is_sealed=True, status="SEALED",
            )
            db.add(carton)
            db.commit()
            carton_id = carton.id
        finally:
            db.close()
        with TestClient(app) as client:
            token = self._login(client, "admin")
            headers = {"Authorization": f"Bearer {token}", "Idempotency-Key": "transfer-001"}
            body = {"carton_id": carton_id, "source_location": "F1-R1", "destination_location": "F2-R2"}
            first = client.post("/api/inventory/transfers", headers=headers, json=body)
            second = client.post("/api/inventory/transfers", headers=headers, json=body)
            self.assertEqual(first.status_code, 200, first.text)
            self.assertEqual(second.status_code, 200, second.text)
            self.assertEqual(second.json(), first.json())
        db = SessionLocal()
        try:
            self.assertEqual(db.query(Carton).filter(Carton.id == carton_id).one().location, "F2-R2")
            self.assertEqual(db.query(StockLedger).filter(
                StockLedger.reference_id.like("TRANSFER-%")
            ).count(), 2)
        finally:
            db.close()

    def test_logout_revokes_the_server_issued_token(self):
        with TestClient(app) as client:
            token = self._login(client, "admin")
            headers = {"Authorization": f"Bearer {token}"}
            self.assertEqual(client.post("/api/auth/logout", headers=headers).status_code, 200)
            self.assertEqual(client.get("/api/inventory/items", headers=headers).status_code, 401)

    def test_ocr_parser_never_fabricates_an_invoice(self):
        parsed = parse_mask_invoice_text("unreadable document text")
        self.assertIsNone(parsed["invoice_number"])
        self.assertEqual(parsed["inventory_items"], [])
        self.assertTrue(parsed["review_required"])

    def test_invoice_parser_reads_aligned_medicine_rows_and_separates_charges(self):
        parsed = parse_mask_invoice_text(
            "Invoice No CO2627/5611\n"
            "Party Name :\n"
            "Supplier Address                                      CUSTOMER PHARMACY\n"
            "Cases 14\n"
            "S.N.   HSN Code   Product Name             OLD MRP   Pack       Batch    "
            "Mfg.by    Mfg.   Exp.   QTY.in STR.   NEW M.R.P   Rate   Amount\n"
            "  1.   30049099   PG NERV-75 CAP          159.00    10X10(BL)  KC26176  "
            "KATHKIN   11/26  10/28  18800          149.00      8.00   157920.00\n"
            "  2.   996519     Add FREIGHT CHARGES       0.00                              "
            "0         0.00        4500.00\n"
            "CLASS TOTAL\n"
        )
        self.assertEqual(parsed["invoice_number"], "CO2627/5611")
        self.assertEqual(parsed["consignee"], "CUSTOMER PHARMACY")
        self.assertEqual(parsed["total_cases_declared"], 14)
        self.assertEqual(len(parsed["inventory_items"]), 1)
        item = parsed["inventory_items"][0]
        self.assertEqual(item["product_name"], "PG NERV-75 CAP")
        self.assertEqual(item["batch_number"], "KC26176")
        self.assertEqual(item["declared_strips"], 18800)
        self.assertEqual(item["mrp"], 149.0)
        self.assertEqual(item["rate"], 8.0)
        self.assertEqual(parsed["filtered_non_stock_lines"][0]["amount"], 4500.0)

    def test_incomplete_rows_are_reviewable_and_service_hsn_is_not_stock(self):
        parsed = parse_mask_invoice_text(
            "S.N. HSN Code Product Name OLD MRP Pack Batch Mfg. Exp. Qty\n"
            "1. 30049099 ABC TAB unreadable data\n"
            "2. 996519 TAB TRANSPORT CHARGES 0.00 100.00\n"
            "CLASS TOTAL\n"
        )
        self.assertEqual(len(parsed["inventory_items"]), 1)
        self.assertEqual(parsed["inventory_items"][0]["product_name"], "ABC TAB unreadable data")
        self.assertIsNone(parsed["inventory_items"][0]["batch_number"])
        self.assertEqual(len(parsed["filtered_non_stock_lines"]), 1)

    def test_native_pdf_and_docx_document_text_extraction(self):
        import fitz
        from reportlab.pdfgen import canvas

        pdf_buffer = io.BytesIO()
        pdf = canvas.Canvas(pdf_buffer)
        pdf.drawString(40, 800, "Invoice No INV-PDF-1 Supplier Care Formulation Labs")
        pdf.save()
        pdf_result = extract_document_text(pdf_buffer.getvalue(), "invoice.pdf")
        self.assertEqual(pdf_result["file_type"], "pdf")
        self.assertEqual(pdf_result["method"], "pdf-text")
        self.assertIn("INV-PDF-1", pdf_result["text"])

        image_buffer = io.BytesIO()
        Image.new("RGB", (240, 80), "white").save(image_buffer, format="PNG")
        scanned_pdf = fitz.open()
        scanned_page = scanned_pdf.new_page(width=300, height=100)
        scanned_page.insert_image(scanned_page.rect, stream=image_buffer.getvalue())
        with patch("main._ocr_image", return_value="scanned invoice text"):
            scanned_result = extract_document_text(scanned_pdf.tobytes(), "scanned.pdf")
        scanned_pdf.close()
        self.assertEqual(scanned_result["method"], "pdf-ocr")
        self.assertEqual(scanned_result["text"], "scanned invoice text")

        docx_buffer = io.BytesIO()
        document_xml = (
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>Invoice No INV-DOCX-1</w:t></w:r></w:p></w:body></w:document>"
        )
        with zipfile.ZipFile(docx_buffer, "w") as archive:
            archive.writestr("word/document.xml", document_xml)
        docx_result = extract_document_text(docx_buffer.getvalue(), "invoice.docx")
        self.assertEqual(docx_result["file_type"], "docx")
        self.assertEqual(docx_result["method"], "docx-text")
        self.assertIn("INV-DOCX-1", docx_result["text"])

        docx_with_image = io.BytesIO()
        with zipfile.ZipFile(docx_with_image, "w") as archive:
            archive.writestr("word/document.xml", document_xml)
            archive.writestr("word/media/image1.png", image_buffer.getvalue())
        with patch("main._ocr_image", return_value="embedded image text"):
            image_docx_result = extract_document_text(
                docx_with_image.getvalue(),
                "invoice-with-image.docx",
            )
        self.assertEqual(image_docx_result["method"], "docx-text+image-ocr")
        self.assertIn("embedded image text", image_docx_result["text"])

        with TestClient(app) as client:
            token = self._login(client, "admin")
            headers = {"Authorization": f"Bearer {token}"}
            inward_response = client.post(
                "/api/inward/upload-invoice",
                headers=headers,
                files={"file": ("invoice.pdf", pdf_buffer.getvalue(), "application/pdf")},
            )
            self.assertEqual(inward_response.status_code, 200, inward_response.text)
            self.assertEqual(inward_response.json()["status"], "DRAFT")
            self.assertFalse(inward_response.json()["stock_posted"])
            self.assertEqual(
                inward_response.json()["document_processing"]["method"],
                "pdf-text",
            )
            pdf_response = client.post(
                "/api/ocr/process",
                headers=headers,
                files={"file": ("invoice.pdf", pdf_buffer.getvalue(), "application/pdf")},
            )
            self.assertEqual(pdf_response.status_code, 200, pdf_response.text)
            self.assertEqual(pdf_response.json()["method"], "pdf-text")
            docx_response = client.post(
                "/api/ocr/process",
                headers=headers,
                files={
                    "file": (
                        "invoice.docx",
                        docx_buffer.getvalue(),
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    ),
                },
            )
            self.assertEqual(docx_response.status_code, 200, docx_response.text)
            self.assertIn("INV-DOCX-1", docx_response.json()["extracted_text"])

    def test_authenticated_image_ocr_endpoint(self):
        if shutil.which("tesseract") is None:
            self.skipTest("Tesseract OCR executable is not installed")
        image_buffer = io.BytesIO()
        Image.new("RGB", (240, 80), "white").save(image_buffer, format="PNG")
        with TestClient(app) as client:
            token = self._login(client, "admin")
            response = client.post(
                "/api/ocr/process",
                headers={"Authorization": f"Bearer {token}"},
                files={"file": ("sample.png", image_buffer.getvalue(), "image/png")},
            )
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["status"], "success")

    def test_inward_review_count_checker_and_grn_are_distinct(self):
        db = SessionLocal()
        try:
            db.add(Product(name="TEST MED TAB", sku="TEST-001", hsn_code="30049099"))
            db.add(Location(name="TEST-RACK-01", floor="Basement", rack_code="TEST-RACK-01"))
            receipt = InwardReceipt(status="DRAFT", created_by="operator", invoice_number="INV-TEST")
            db.add(receipt)
            db.commit()
            receipt_id = receipt.id
            db.commit()
        finally:
            db.close()
        with TestClient(app) as client:
            operator_token = self._login(client, "operator")
            operator_headers = {"Authorization": f"Bearer {operator_token}"}
            review = client.post(f"/api/inward/{receipt_id}/review", headers=operator_headers, json={
                "lines": [{
                    "product_name": "TEST MED TAB",
                    "batch_number": "TEST-BATCH-01",
                    "declared_quantity": 6,
                    "carton_count": 4,
                    "mfg_date": "01/26",
                    "expiry_date": "12/27",
                    "rate": "1.25",
                    "mrp": "2.50",
                    "location": "TEST-RACK-01",
                }],
            })
            self.assertEqual(review.status_code, 200, review.text)
            db = SessionLocal()
            try:
                line_id = db.query(__import__("database").InwardReceiptLine).filter_by(
                    receipt_id=receipt_id
                ).first().id
            finally:
                db.close()
            missing_reason = client.post("/api/inward/verify-carton-item", headers=operator_headers, json={
                "receipt_id": receipt_id, "line_id": line_id,
                "carton_quantities": [1, 2, 1, 3], "allocated_space": "TEST-RACK-01",
            })
            self.assertEqual(missing_reason.status_code, 422)
            legacy_count = client.post("/api/inward/verify-carton-item", headers=operator_headers, json={
                "receipt_id": receipt_id, "line_id": line_id, "total_quantity": 7,
                "carton_count": 4, "allocated_space": "TEST-RACK-01",
            })
            self.assertEqual(legacy_count.status_code, 422)
            count = client.post("/api/inward/verify-carton-item", headers=operator_headers, json={
                "receipt_id": receipt_id,
                "line_id": line_id,
                "carton_quantities": [1, 2, 1, 3],
                "discrepancy_reason": "Extra unit received",
                "allocated_space": "TEST-RACK-01",
            })
            self.assertEqual(count.status_code, 200, count.text)
            self.assertFalse(count.json()["stock_posted"])
            snapshot = client.get(f"/api/inward/{receipt_id}", headers=operator_headers)
            self.assertEqual(snapshot.status_code, 200, snapshot.text)
            draft_qrs = [d["qr_code"] for d in snapshot.json()["lines"][0]["cartons"]]
            self.assertEqual(len(set(draft_qrs)), 4)
            repeated_count = client.post("/api/inward/verify-carton-item", headers=operator_headers, json={
                "receipt_id": receipt_id, "line_id": line_id, "carton_quantities": [7],
                "allocated_space": "TEST-RACK-01", "discrepancy_reason": "extra"
            })
            self.assertEqual(repeated_count.status_code, 409)
            same_actor = client.post("/api/inward/physical-verification", headers=operator_headers, json={
                "receipt_id": receipt_id, "line_id": line_id, "actual_quantity": 7,
                "carton_quantities": [1, 2, 1, 3],
            })
            self.assertEqual(same_actor.status_code, 403)
            reset = client.post(f"/api/inward/{receipt_id}/lines/{line_id}/recount", headers=operator_headers, json={"reason": "Count correction"})
            self.assertEqual(reset.status_code, 200, reset.text)
            self.assertEqual(reset.json()["invalidated_qr_count"], 4)
            recounted = client.post("/api/inward/verify-carton-item", headers=operator_headers, json={
                "receipt_id": receipt_id, "line_id": line_id, "carton_quantities": [1, 2, 1, 3],
                "allocated_space": "TEST-RACK-01", "discrepancy_reason": "Extra unit received"
            })
            self.assertEqual(recounted.status_code, 200, recounted.text)
            replacement = client.get(f"/api/inward/{receipt_id}", headers=operator_headers).json()["lines"][0]["cartons"]
            replacement_qrs = [d["qr_code"] for d in replacement]
            self.assertFalse(set(draft_qrs) & set(replacement_qrs))
            draft_qrs = replacement_qrs
            checker_token = self._login(client, "admin")
            checker_headers = {"Authorization": f"Bearer {checker_token}"}
            wrong_cartons = client.post("/api/inward/physical-verification", headers=checker_headers, json={
                "receipt_id": receipt_id, "line_id": line_id, "actual_quantity": 7,
                "carton_quantities": [2, 2, 2, 1],
            })
            self.assertEqual(wrong_cartons.status_code, 409)
            checked = client.post("/api/inward/physical-verification", headers=checker_headers, json={
                "receipt_id": receipt_id,
                "line_id": line_id,
                "expected_quantity": 6,
                "actual_quantity": 7,
                "carton_quantities": [1, 2, 1, 3],
                "checker_name": "forged-name-is-ignored",
                "checker_role": "operator",
            })
            self.assertEqual(checked.status_code, 200, checked.text)
            self.assertEqual(checked.json()["variance"], 1)
            self.assertEqual(client.post(f"/api/inward/{receipt_id}/lines/{line_id}/recount", headers=operator_headers, json={"reason":"late"}).status_code, 409)
            pre_post_db = SessionLocal()
            try:
                self.assertEqual(pre_post_db.query(Carton).count(), 0)
            finally:
                pre_post_db.close()
            blocked = client.post(f"/api/inward/{receipt_id}/post-grn", headers=checker_headers)
            self.assertEqual(blocked.status_code, 409)
            _insert_user("admin2", "admin")
            different_admin_token = self._login(client, "admin2")
            different_admin_headers = {"Authorization": f"Bearer {different_admin_token}"}
            wrong_checker_post = client.post(
                f"/api/inward/{receipt_id}/post-grn",
                headers=different_admin_headers,
            )
            self.assertEqual(wrong_checker_post.status_code, 403)
            approver_token = self._login(client, "superadmin")
            approver_headers = {"Authorization": f"Bearer {approver_token}"}
            db = SessionLocal()
            try:
                approval = db.query(ApprovalRequest).filter(
                    ApprovalRequest.reference_id.like(f"INWARD-{receipt_id}-LINE-%")
                ).first()
                approval_id = approval.id
            finally:
                db.close()
            approved = client.post("/api/approvals/approve", headers=approver_headers, json={
                "approval_id": approval_id,
                "action": "approve",
                "approved_by": "forged-admin",
            })
            self.assertEqual(approved.status_code, 200, approved.text)
            posted = client.post(f"/api/inward/{receipt_id}/post-grn", headers=checker_headers)
            self.assertEqual(posted.status_code, 200, posted.text)
            self.assertFalse(posted.json()["rfid_encoded"])
            self.assertEqual(len(posted.json()["cartons"]), 4)
            self.assertEqual([c["qr_code"] for c in posted.json()["cartons"]], draft_qrs)
            self.assertEqual(client.post(f"/api/inward/{receipt_id}/post-grn", headers=checker_headers).status_code, 409)
            label = client.get(
                f"/api/labels/carton/{posted.json()['cartons'][0]['id']}",
                headers=checker_headers,
            )
            self.assertEqual(label.status_code, 200, label.text)
            self.assertFalse(label.json()["rfid_encoded"])
            self.assertEqual(label.json()["printer_status"], "NOT_CONFIGURED")
            stock_db = SessionLocal()
            try:
                self.assertEqual(sorted(row.current_quantity for row in stock_db.query(Carton).all()), [1, 1, 2, 3])
                self.assertEqual(sum(row.current_quantity for row in stock_db.query(Carton).all()), 7)
                self.assertEqual(
                    stock_db.query(StockLedger).filter_by(action="INWARD_GRN_CARTON").count(),
                    4,
                )
                approval = stock_db.query(ApprovalRequest).filter(
                    ApprovalRequest.reference_id.like(f"INWARD-{receipt_id}-LINE-%")
                ).first()
                self.assertEqual(approval.approved_by, "superadmin")
            finally:
                stock_db.close()

    def test_pick_uses_authenticated_actor_and_idempotency(self):
        db = SessionLocal()
        try:
            product = Product(name="PICK MED", sku="PICK-001", hsn_code="30049099")
            db.add(product)
            db.flush()
            batch = Batch(
                product_id=product.id, batch_number="PICK-BATCH",
                mfg_date="01/26", expiry_date="12/30", mrp=2, rate=1,
                qc_status="RELEASED",
            )
            order = ChallanOrder(challan_number="CH-PICK", customer_name="Customer")
            location = Location(name="PICK-RACK", floor="Ground Floor")
            db.add_all([batch, order, location])
            db.flush()
            carton = Carton(
                batch_id=batch.id, location="PICK-RACK", initial_quantity=10,
                current_quantity=10, epc=None, barcode=None,
            )
            db.add(carton)
            item = ChallanItem(
                order_id=order.id, product_name=product.name, batch_number=batch.batch_number,
                batch_id=batch.id, required_qty=5, picked_qty=0, packed_qty=0,
                source_location="PICK-RACK",
            )
            db.add(item)
            db.commit()
            item_id = item.id
        finally:
            db.close()
        with TestClient(app) as client:
            picker_token = self._login(client, "picker")
            headers = {"Authorization": f"Bearer {picker_token}"}
            payload = {"item_id": item_id, "picked_quantity": 5, "operator_name": "spoofed", "idempotency_key": "pick-a"}
            first = client.post("/api/orders/scan-pick", headers=headers, json=payload)
            second = client.post("/api/orders/scan-pick", headers=headers, json=payload)
            self.assertEqual(first.status_code, 200, first.text)
            self.assertEqual(second.json(), first.json())
            db = SessionLocal()
            try:
                self.assertEqual(db.query(Carton).first().current_quantity, 5)
                self.assertEqual(db.query(StockLedger).filter_by(action="PICK_OUTWARD").count(), 1)
                pick_log = db.query(StockLedger).filter_by(action="PICK_OUTWARD").one()
                self.assertEqual(pick_log.operator, "picker")
            finally:
                db.close()
            same_user_check = client.post("/api/orders/pick-confirm", headers=headers, json={
                "item_id": item_id, "confirmed_quantity": 5, "checker_name": "other-user",
            })
            self.assertEqual(same_user_check.status_code, 403)
            checker_token = self._login(client, "admin")
            check = client.post("/api/orders/pick-confirm", headers={
                "Authorization": f"Bearer {checker_token}",
            }, json={"item_id": item_id, "confirmed_quantity": 5, "checker_name": "spoofed"})
            self.assertEqual(check.status_code, 200, check.text)
            pack = client.post("/api/packing/pack-order", headers={
                "Authorization": f"Bearer {checker_token}",
            }, json={"challan_number": "CH-PICK", "packed_items": [{"item_id": item_id, "qty": 5}]})
            self.assertEqual(pack.status_code, 200, pack.text)
            dispatch_preview = client.get(
                "/api/dispatch/prepare-dispatch?challan_number=CH-PICK",
                headers={"Authorization": f"Bearer {checker_token}"},
            )
            self.assertTrue(dispatch_preview.json()["all_items_ready"])
            prepared = client.post("/api/dispatch/prepare-dispatch", headers={
                "Authorization": f"Bearer {checker_token}",
            }, json={"challan_number": "CH-PICK"})
            self.assertEqual(prepared.status_code, 200, prepared.text)
            dispatched = client.post("/api/dispatch/confirm-dispatch", headers={
                "Authorization": f"Bearer {checker_token}",
            }, json={"challan_number": "CH-PICK"})
            self.assertEqual(dispatched.status_code, 200, dispatched.text)
            challan_pdf = client.post("/api/dispatch/generate-challan-pdf", headers={
                "Authorization": f"Bearer {checker_token}",
            }, json={"challan_number": "CH-PICK"})
            self.assertEqual(challan_pdf.status_code, 200, challan_pdf.text)
            self.assertTrue(challan_pdf.json()["pdf_base64"])
            db = SessionLocal()
            try:
                self.assertEqual(db.query(Carton).first().current_quantity, 5)
                self.assertEqual(db.query(StockLedger).filter_by(action="PACKED").one().quantity_changed, 0)
            finally:
                db.close()

    def test_ledger_rows_cannot_be_updated_or_deleted_through_orm(self):
        db = SessionLocal()
        try:
            db.add(StockLedger(action="TEST", quantity_changed=0, balance_after=0))
            db.commit()
            row = db.query(StockLedger).filter_by(action="TEST").one()
            row.notes = "rewrite"
            with self.assertRaisesRegex(ValueError, "append-only"):
                db.commit()
            db.rollback()
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
