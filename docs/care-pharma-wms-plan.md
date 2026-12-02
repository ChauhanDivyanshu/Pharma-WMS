# Care Formulation Labs — Pharma WMS: workflow, demo aur implementation plan

**Status: development prototype, production system nahi.** Yeh document company se confirm hui requirements aur current repository ki capabilities ko alag-alag batata hai. Actual stock, patient safety ya regulatory records ke liye is demo ka use na karein.

## 1. Hum kya bana rahe hain?
Supplier se inward, physical count, carton identification, location-wise stock, challan picking, independent checking aur dispatch tak warehouse ka traceable workflow. Har floor ki actual location aur storage conditions company ke saath configure/validate karni hongi.

| Floor | Confirmed use |
|---|---|
| Basement | Received master cartons, verification, alphabetical floor spaces |
| Ground | Loose medicines, alphabetical racks, packing/checking |
| First | Liquid medicines; storage conditions category ke hisab se |
| Second | Other medicine categories |
| Third | Surgical / medical devices |

Alphabetical placement ek suggestion hai, product category, approved storage conditions aur actual space availability pehle aayenge.

## 2. Packaging aur quantity ka golden rule

- Supplier ka master carton pehle identify hoga. Jab master carton khulega tab practical inner/master medicine box identify kiya jayega; har bottle/tablet/strip par naya tag lagana zaroori nahi.
- Har product ki **base unit** (e.g. bottle, strip, piece) aur approved pack conversion master data mein configure honi chahiye. Tablet, strip aur box equivalent nahi hote. Inward, transfer, pick, return aur dispatch hamesha base units mein record karein; entered quantity ka original unit bhi save karein.
- Example: eye drops ke 2 packs × 20 bottles = 40 bottles. 22 pick karne par ek complete pack aur doosre se 2; 18 bottles baaki. Iska hisaab lot/batch, location aur open pack ke against rahe, 22 individual tags na banayein. Reconciliation: 40 = 22 allocated/dispatched + 18 remaining (assuming no other movement).
- Product name + batch existing identity hai, lekin names duplicate/spelling variation ho sakte hain. Stable internal product ID, verified aliases aur product+batch uniqueness add karni hogi; name alone ko trusted key na banayein.
- Physical stock, reserved stock aur available = physical − reserved ko alag rakhein. Picking par reserve; dispatch par actual physical deduction; cancellation/reversal par reservation release. Ledger aur balances ek atomic transaction mein update hon.

**Current gap:** code ki existing picking implementation carton `current_quantity` ko pick ke waqt ghata deti hai; separate physical/reserved balance above design ki tarah implemented nahi hai. Open inner-box/pack conversions aur individual remaining bottles ka complete model bhi nahi hai. New inward flow mein per-carton quantities manually enter aur independent checker confirm karta hai; older reviewed receipts ko new carton draft workflow mein automatically migrate nahi kiya gaya. Isliye is demo par actual inventory manage na karein.

## 3. Inward se dispatch tak target process

1. Inward draft: supplier, invoice/date, PO, transport, received time, invoice PDF. PDF text available ho to direct extraction, otherwise OCR. Freight/insurance ko stock se alag review karein; unrecognized rows manually add karein.
2. Operator extracted product, batch, dates, unit aur invoice quantity ko source se match/correct kare. Invoice aur physical quantities alag save hon. Actual carton count aur per-carton quantity record hon; shortage/damage/excess par reason mandatory aur authorized approval.
3. Independent checker physical data check kare. Approved GRN post par carton IDs aur matching ledger entries atomic create hon. QR print ke baad label physically scan se verify ho. RFID sirf actual compatible printer/tag, assigned EPC and verified encode/readback se marked successful ho.
4. Approved location rules ke hisaab se putaway. Basement master carton se floor transfer ke liye source issue aur destination receipt independently confirm hon; partial transfer aur opened pack balances track hon.
5. Customer PDF challan extract karein, manual confirmation ke baad order banayein. Product/batch disambiguation aur unit validation compulsory. FEFO se released, unexpired stock suggest ho; specified batch lock allow ho only if valid and available. Override reason/authorization audited.
6. Picker suggested location pe scan/confirm karke quantity allocate kare. Packing cartons aur exact product/batch/quantity association record hon. Different person independently check kare; mismatch resolution and recheck required. Same picker/packer checker na ho.
7. Successful check ke baad dispatch: carton count, vehicle, gate pass aur confirmation. Physical stock deduction once only; idempotent operations and audit trail. Returns/quarantine separately approved.

## 4. Identification, printing, OCR

- QR payload internal unique carton/box ID ho sakta hai; QR aur RFID EPC same cheez nahi. Zebra printer ki DPI, media, connectivity aur QR scan test on-site karein.
- GS1 EPC banane se pehle valid company prefix, product identifier, partition, serial allocation aur tag compatibility validate karna hoga. Unsupported/fake EPC ya print command ko actual encoded tag na bataayein. Printing, encoding aur readback ke failures separately show hon.
- Current inward screen per-carton QR image browser print dialog se print kar sakti hai. Yeh printer response ya scan/readback confirm nahi karta; Zebra direct integration aur RFID encoding supported nahi hain. Physical label ko manually scan-check karein.
- OCR 100% guaranteed nahi: scanned quality, language, merged rows aur vendor format matter karte hain. Human review essential; unknown fields blank rakhein. Saved draft stock nahi hai. PDF size max 20 MiB, maximum 30 pages; scanned PDF/image ke liye separately installed Tesseract required.
- Attached selectable-text PDFs par local test: purchase invoice 1 item, sale bill 12 items, aur invoice 1 PDF 1 item + 2 non-stock charges candidates. Ye bas extraction smoke test hai, correctness guarantee ya scanned-document benchmark nahi. Sales bill ko inward ke roop mein post na karein; challan import workflow abhi complete nahi.

## 5. Database aur architecture target

Next.js UI → relative `/api` proxy → FastAPI + SQLAlchemy → PostgreSQL. SQLite sirf isolated development/demo. Alembic versioned migrations; backup/restore aur least privilege roles. OCR worker aur printer adapter baad mein, network/auth and hardware validation ke saath.

Core tables target: users/roles; products, product aliases, packaging conversions; suppliers; batches (expiry and QC); floors/locations; inward receipts/lines/discrepancies; cartons, inner boxes/labels; inventory balances and append-only ledger; transfers with issue/receipt; orders/items; reservations/picks; packing cartons/items; independent checks; dispatch; approvals and audit. Store base-unit balances with product, batch, location and container identity, use database constraints and transaction locking. Serial/QR unique indexes and idempotency keys prevent duplicates. Validate concurrency, expired/QC-held stock and rounding/conversion rules in tests.

Existing code ka schema aur endpoints target se different hain; migrations aur workflow changes required. No claim of complete ledger immutability or 21 CFR Part 11/GDP/Schedule M compliance. QA/regulatory team ko applicability, electronic signatures, SOPs, validation, retention, access controls aur recovery independently assess karni hogi.

## 6. Demo: current code mein kya dekh sakte hain?

- Login, dashboard, supplier-document upload aur editable extracted invoice candidates; missing rows manually add/remove; excluded charge candidates visible; review save creates a draft and **does not post stock**.
- Inward mein reviewed invoice table, per-carton count, draft QR print, independent checker, variance approval aur atomic GRN posting available hai. Admin approved product/location master create kar sakta hai. Independent check se pehle count reset/recount ho sakta hai; purane QR invalid hote hain aur printed labels physically remove karne honge. Independent check ke baad correction workflow abhi available nahi: administrator ko escalate karein. Other workflows acceptance-tested complete warehouse process nahi hain.
- No production printer/RFID connection, no guaranteed OCR, no complete PDF challan import, unit conversions, full two-step transfer or reservation-based dispatch. Demo data ko real data se na milayein.

## 7. Windows par isolated local setup

Python 3.11, Node.js aur npm install karein. Repository root se do PowerShell windows use karein. Image/scanned PDF ke liye Tesseract separately install karke `TESSERACT_CMD` set karein (standard Windows path auto-detected). Backend database local development ke liye naya banega; existing production data par ye commands na chalayein.

**Window 1 — backend**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:WMS_ENV = 'development'
$bytes = New-Object byte[] 48
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes); $rng.Dispose()
$env:JWT_SECRET = [Convert]::ToBase64String($bytes)
$env:CORS_ALLOWLIST = 'http://localhost:3000'
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe .\manage_user.py --username demo_admin --role admin --full-name 'Demo Admin'
# Password prompt par unique 12+ character password enter aur confirm karein.
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```
Doosra `admin` user (checker) aur alag `superadmin` user (variance approval) bhi `manage_user.py` se create karein; har account ka unique password rakhein. Agar user already exists toh us user ka `manage_user.py` step repeat na karein. `alembic upgrade head` ke liye database backup pehle lein. Existing incomplete receipts jinke paas per-carton draft IDs nahi hain unka GRN block hoga; migration/recount ke liye administrator se reviewed procedure banwayein. Secret same backend session mein rahe. Local development ke liye restart ke baad naya secret purane sessions invalidate karta hai.

**Window 2 — frontend**
```powershell
cd frontend
npm ci
npm run dev
```
`http://localhost:3000` par Admin role, `demo_admin` aur chosen password se login karein. Supplier inward screen mein purchase invoice select karein, har value source se verify karein, missing lines add karein aur review save karein. Receipt ID note karein. Table ke neeche har physical carton ki quantity comma-separated enter karein (ek carton mein 1800 = `1800`, do cartons = `1800,1200`); units invoice wali hi hon. Admin pehle approved product master aur basement location create kare. Count save karke har QR browser print dialog se print aur physically scan karein. Phir alag authorized admin account se sign in karke receipt ID reopen, har quantity independently enter aur check karein. Invoice aur physical total differ ho to reason mandatory hai aur third authorized superadmin se variance approval chahiye; checker wapas sign in karke GRN submit karta hai. Successful GRN ke baad hi stock inventory mein dikhega. QR print success / label lagna system automatically confirm nahi karta. Interactive API docs is build mein disabled hain. Sales PDFs customer challan ke examples hain, purchase receipt nahi.

**Tests:** backend `python -m unittest discover -s tests -v` (venv Python use karein); frontend `npm run build`. PostgreSQL concurrency, real scans/printer, backup/restore, permissions aur warehouse UAT abhi separately karni hogi.

## 8. Implementation milestones / acceptance

1. **Discovery:** actual floor mapping, storage requirements, approved units and pack conversions, supplier/customer samples, barcode and hardware models confirm. QA signs off.
2. **Foundation:** product/batch/location masters, roles, authentication, migrations, audit, backups; duplicate-name resolution and access tests.
3. **Inward:** diverse real samples, OCR evaluation and manual review, independently verified actual per-carton quantities, discrepancy approval, atomic GRN.
4. **Labels and transfer:** QR print/scan, controlled RFID EPC allocation and real encode/readback; partially open packs, transfer receipt and reconciliation.
5. **Orders:** PDF challan import/review, FEFO/batch lock, physical/reserved stock, concurrent allocations and cancellation/reversal.
6. **Packing and dispatch:** independent checker, mismatch/recheck, exact packing associations, dispatch-once deduction and gate pass.
7. **Release:** end-to-end UAT including 20+2/18 example, shortages, multiple batches, held/expired stock, printer failure, retries, concurrent picks and recovery; QA approval before production.

Open decisions: exact per-product base units/conversions; carton quantities; labeling/printing hardware and EPC prefix; precise transfer authorization and checkers; approved expiry cutoff/FEFO override; valid location map, import template and reconciliation SOP. No real customer or supplier data should be committed to the repository.
