# Pharma WMS backend runtime

For an existing checkout with missing QR dependencies, migration revision mismatch, or login/API errors, see [Windows troubleshooting](../docs/windows-troubleshooting.md).

## Local development on Windows

Use the WMS backend virtual environment explicitly. Run these commands in one
PowerShell session; do not activate or invoke another project environment.
`WMS_ENV=development` is the explicit opt-in for local SQLite. When
`DATABASE_URL` is absent, the service uses
`backend\pharma_wms_development.db`, never `pharma_wms.db` or
`care_pharma_wms.db`.

```powershell
Set-Location C:\Users\Dell\Desktop\pharma-wms\backend
$env:WMS_ENV = "development"
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue

# Supply an ephemeral local signing secret; do not put a real deployment
# secret in source control or reuse this value in production.
$secretBytes = New-Object byte[] 48
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($secretBytes)
$rng.Dispose()
$env:JWT_SECRET = [Convert]::ToBase64String($secretBytes)
$env:CORS_ALLOWLIST = "http://localhost:3000,app://pharma-wms"

# Apply explicit, versioned migrations before startup.
.\.venv\Scripts\python.exe -m alembic upgrade head

# Run the backend regression suite when needed.
.\.venv\Scripts\python.exe -m unittest discover -s tests -v

# Start Uvicorn from the WMS virtual environment.
.\.venv\Scripts\python.exe -m uvicorn main:app --port 8000 --reload
```

In another PowerShell window, repeat the environment setup above before using
backend tools. Always use `.\.venv\Scripts\python.exe` for Python, Alembic,
Uvicorn, and tests. Invoking bare `python`, `uvicorn`, or a different virtual
environment can load packages from another project.

## Invoice OCR formats

The inward upload and `/api/ocr/process` endpoints accept common image files,
PDF, and modern Word `.docx` files up to 20 MiB and 30 PDF/image pages. PDFs
with selectable text are read directly; scanned pages and images use
Tesseract OCR. PyMuPDF renders scanned PDF pages, so Poppler is not required.
DOCX paragraphs and tables are read from the document, and embedded images are
sent through OCR. Legacy binary Word `.doc` files are not supported.

Install Tesseract separately for image and scanned-document OCR. On Windows,
the standard `C:\Program Files\Tesseract-OCR\tesseract.exe` location is
detected automatically; set `TESSERACT_CMD` if it is installed elsewhere.
Selectable-text PDFs and text-only DOCX files do not require Tesseract.

The development database is not created or migrated by application startup.
Run `alembic upgrade head` explicitly. Startup checks connectivity and the
expected Alembic revision; it does not create tables, seed demo data, repair
schema, or switch databases after a connection error.

## Employee accounts

The login screen role selector is a context check only; the API grants the
role already stored on that employee's account. Provision accounts locally
with the CLI after setting the same development environment variables above:

```powershell
.\.venv\Scripts\python.exe .\manage_user.py `
  --username picker01 --role picker `
  --full-name "Warehouse Picker" --facility "WH01"
```

Use `superadmin`, `admin`, `picker`, `packer`, `dispatcher`, or `operator` for
`--role`. The CLI prompts for a password and confirmation; use a distinct
password of at least 12 characters for every employee. The development
database is not seeded with demo accounts, and shared/default passwords are
intentionally not enabled so stock and dispatch actions remain attributable
to individual employees.

## Production

Production requires operator-supplied PostgreSQL `DATABASE_URL` plus the
approved `JWT_SECRET`, exact `CORS_ALLOWLIST`, and role/action configuration.
Set `WMS_ENV=production` and provide PostgreSQL configuration through the
approved deployment secret/configuration mechanism, then explicitly run
`.\.venv\Scripts\python.exe -m alembic upgrade head` before starting the
service. Production rejects SQLite and a missing `DATABASE_URL`; connection
or migration errors are fatal and never trigger a local fallback.

Do not copy example development values into a production environment.

## Existing SQLite files and compatibility migration

`pharma_wms.db` and `care_pharma_wms.db` are distinct, unversioned data sets.
Neither is selected automatically, and no authority/merge decision has been
made. Do not point the development fallback at either file, stamp either file
with a migration revision, or run migration tests against the originals.
Unversioned non-empty databases are intentionally rejected by the initial
migration until an owner-approved lineage and data-preservation plan exists.

Revision `0002_legacy_sqlite_columns` adds the nullable `users.created_at` and
`products.storage_category` columns if absent from a database already at the
supported `0001_initial` baseline. It adds no fabricated timestamps or storage
classifications, does not drop/recreate tables, and is a no-op if the columns
already exist. Apply it only via `alembic upgrade head` to a supported,
versioned database. Validate any data-bearing candidate on a verified
temporary copy after approval; retain originals unchanged.

For example, to test only a disposable development database:

```powershell
Set-Location C:\Users\Dell\Desktop\pharma-wms\backend
$env:WMS_ENV = "test"
$env:DATABASE_URL = "sqlite:///C:/Users/Dell/Desktop/wms-migration-test.sqlite"
.\.venv\Scripts\python.exe -m alembic upgrade head
```

Use a unique disposable path, verify row counts and application behavior, and
remove the temporary file only after review. Never substitute either existing
legacy database path in this test command.
