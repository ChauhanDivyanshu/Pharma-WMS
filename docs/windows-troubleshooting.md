# Windows troubleshooting — existing Pharma WMS checkout

Yeh guide current development checkout ke liye hai, production deployment ke liye nahi. Isse database delete nahi hota aur credentials code mein save nahi hote. GitHub pull karne se local `node_modules` ya database schema automatically update nahi hote.

## 1. Pehle server stop karein aur code verify karein

Frontend aur backend PowerShell windows mein ek baar `Ctrl+C` dabayein. `KeyboardInterrupt`/`CancelledError` jo stopping ya reload ke time aata hai, apne aap mein database error nahi hai; dekhein ki baad mein `Application startup complete` aaya ya `Application startup failed`.

Repository root mein:

```powershell
cd C:\Users\Dell\Desktop\pharma-wms
git status --short
git log -1 --oneline
git branch --show-current
```

Agar local modifications dikh rahe hain, pehle unki backup/copy ya apni branch par commit karein. Git pull overwrite warning ko bypass karne ke liye `reset --hard`, `clean`, database delete, ya bina samjhe stash pop mat karein. Verify karein ki checkout mein `frontend/package-lock.json` aur `backend/migrations/versions/0003_inward_carton_drafts.py` hain. Agar nahi, toh correct updated branch/commit lene ke liye changes preserve karne ke baad Git update karein.

## 2. `Can't resolve 'qrcode.react'`

Pull ke baad package definition update hui, lekin installed `node_modules` automatically update nahi hote. Frontend server stop karke:

```powershell
cd C:\Users\Dell\Desktop\pharma-wms\frontend
npm ci
npm ls qrcode.react
npm run dev
```

`npm ci` lockfile ke exact packages install karta hai aur **frontend ke node_modules ko replace karta hai**, source files ya database ko nahi. Agar aapne `node_modules` mein koi manual changes kiye hain toh pehle unhe preserve karein. `npm ci` fail ho toh uska poora error dekhein; agar `npm ls` package nahi dikhata toh install complete nahi hua. Is repo mein `qrcode.react` already `package.json` aur lockfile mein hai; alag se `npm install qrcode.react` karke versions change karne ki zaroorat nahi.

Agar successful install aur server restart ke baad bhi webpack `.next` cache error aaye, frontend server band rakhein aur sirf generated cache ko remove karein: `Remove-Item -Recurse -Force .next`. Phir `npm run dev`. Yeh fallback hai, pehla step nahi. Agar aapko cache preserve karna ho toh pehle rename/backup karein.

## 3. `Unsupported database revision '0002...' expected '0003...'`

Iska matlab running code nayi migration expect kar raha hai, par **backend jis database se connected hai** woh abhi `0002` par hai. Jo `alembic upgrade head` logs aapne diye hain woh `0003` file pull hone se pehle ke hain; dobara migration **same database aur same environment** mein chalani hogi.

Backend server stop rakhein. Usi PowerShell session/environment ko use karein jisme backend start karte hain. `WMS_ENV`, `DATABASE_URL` ya `JWT_SECRET` ko bina samjhe change/remove na karein, nahi toh migration aur server alag database use kar sakte hain. Path inspect karne ke liye, secrets chat mein share kiye bina:

```powershell
cd C:\Users\Dell\Desktop\pharma-wms\backend
.\.venv\Scripts\python.exe -c "from runtime_config import load_database_url; from sqlalchemy.engine import make_url; from pathlib import Path; u,mode=load_database_url(); p=make_url(u); print('Mode:',mode); print('Database:',str(Path(p.database).resolve()) if p.drivername == 'sqlite' and p.database not in (None, ':memory:') else p.drivername + ' (connection details hidden)')"
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe -m alembic heads
```

Verify karein path expected file hai, `current` mein `0002_legacy_sqlite_columns` hai aur `heads` mein `0003_inward_carton_drafts` hai. SQLite file ka verified backup lein (active database ka SQLite backup API use karein, ya DBA-approved backup; simple copy while server/writers running safe nahi hai). Production/shared database ho toh authorized administrator se backup aur migration approve karayein.

Sirf expected, supported `0002` database par backup aur verification ke baad:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m alembic current
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Expected current revision `0003_inward_carton_drafts` aur Uvicorn log `Application startup complete` hona chahiye. Agar `current` empty, alag revision ho, DB unversioned ho, ya migration fail ho, toh `stamp`, schema manually edit, ya DB delete mat karein; error aur sanitized database type/path ke saath administrator se check karayein. Existing incomplete receipts aur data ka review migration ke baad bhi required hai.

## 4. Login 401, repeated requests, aur API 404/HTML

- `POST /api/auth/login 401`: username/password galat ya account us DB mein nahi. `selected role` account ki role se match honi chahiye (mismatch 403). Known employee credentials use karein; is project mein default/demo account automatically create nahi hota. User provisioning `backend/README.md` mein hai. Password ya secret kisi ko chat mein na bhejein.
- Logged-in request 401: token expire/revoke ho sakta hai (default 15 minutes), ya backend restart par signing secret change ho gaya. Sign in again; frontend latest version expiry par login screen kholta hai. Secret stable and secure rakhein; backend running rehne par usi configured value ka use karein.
- Purane log mein Next.js ne `/api/...` ka HTML 404 return kiya; isse `Unexpected token '<'` hua. Current `frontend/next.config.js` `/api/*` ko server-side `WMS_API_URL` ya default `http://127.0.0.1:8000` par proxy karta hai. Backend ko pehle start karein, correct config ke saath frontend restart karein. Agar port alag hai toh frontend PowerShell session mein `WMS_API_URL` backend origin par set karein; browser code mein localhost hardcode mat karein.
- Verification: backend running hone par PowerShell mein `Invoke-RestMethod http://127.0.0.1:8000/api/health` aur `Invoke-RestMethod http://localhost:3000/api/health` dono ka status `healthy` hona chahiye. Proxy path mein 404/HTML ho toh correct checkout aur `next.config.js` verify karein. Frontend se real user session ke bina protected inventory API 401 expected hai; 403 means permission denied.
- `422` upload validation error hai; screen par displayed API detail aur uploaded file type/size dekhein. `500` ke liye us request ke time ka **backend traceback** chahiye. Aapke logs mein later OCR/upload 200 bhi hai, isliye purane 422/500 ka exact cause logs se confirm nahi hota. Scanned images/PDF ke liye separately Tesseract install karna padta hai; selectable-text PDFs mein Tesseract nahi chahiye.

React 18 deprecation message Next.js 16 warning hai, `qrcode.react` missing error ka cause nahi. React upgrade iske fix ke liye zaroori nahi hai.
