# Pharma WMS - Baale (Operator) Operations Guide
## Care Formulation Labs Pvt. Ltd.

## Overview
This document explains the complete warehouse management workflow for handheld device operators. The Pharma WMS system handles multi-floor warehouse operations with role-based access control.

---

## 📱 Access & Login

### How to Access
1. Open the Pharma WMS app on your handheld device
2. Navigate to: `http://<server-ip>:8000` (backend) and `http://<device-ip>:3000` (frontend)
3. Login credentials (provided by supervisor):
   - **Operator**: username `operator`, password `password123`
   - **Picker**: username `picker`, password `password123`
   - **Admin**: username `admin`, password `password123`
   - **Superadmin**: username `superadmin`, password `password123`

### Role-Based Access
- **Operator**: Inward & GRN only
- **Picker**: Picking & Dispatch modules
- **Admin**: Dashboard + Inventory + Inward + Picking + Dispatch + Batches
- **Superadmin**: All modules including Returns & Audit

---

## 📦 Module Workflow Guide

### 1. INWARD & GRN (Basement) — Operator Role
**When to use**: When receiving new stock from supplier

#### Step-by-Step Process:
| Step | Action | Screenshot/Indicator |
|------|--------|----------------------|
| 1 | **Upload Invoice** | Click "Upload Invoice" button → Select PDF Mask GST invoice |
| 2 | **OCR Parsing** | System auto-parses invoice using Tesseract OCR → Displays extracted data |
| 3 | **Verify Data** | Confirm product name, batch number, quantity, MRP, rate, HSN code |
| 4 | **Physical Verification** | Click "Physical Verification" → Compare expected vs actual quantity |
| 5 | **Status**: | - **SEALED**: Carton not yet opened<br>- **OPEN**: Carton opened<br>- **PARTIALLY_ISSUED**: Some units issued<br>- **EMPTY**: Carton finished |

**Key Fields**:
- Invoice number, date, consignee, E-way bill
- GSTIN, transporter, vehicle number
- Product name, batch number, declared strips
- Rate per unit, MRP, allocated storage space

---

### 2. PICKING & CARTON ALLOCATION (Ground Floor) — Picker Role
**When to use**: When preparing customer orders

#### FEFO Batch Allocation (First Expiry First Out)
System automatically suggests cartons sorted by earliest expiry date:

| Batch Number | Product | Expiry | Available | Location |
|-------------|---------|--------|-----------|----------|
| BT-AB-201 | ABOYVIR OINT | 07/28 | 75 | GF-RACK-B-01 |
| BT-AC-552 | ACIMDAY-250 TAB | 04/28 | 200 | BASEMENT-SPACE-C |

#### Picking Process:
| Step | Action |
|------|--------|
| 1 | Enter Challan Number (e.g., CA017643) → Click "Load" |
| 2 | View order items with required quantities |
| 3 | **Pick Items**: Enter quantity for each product → Click "Pick All Remaining" |
| 4 | **Pick Type**: Select — CARTON (full pack), LOOSE (individual units), or PARTIAL_CARTON |
| 5 | **Checker Confirmation**: Supervisor/another operator confirms picked quantities |
| 6 | **Pack Order**: Pack picked items into cartons |
| 7 | **Completion**: All items picked, confirmed, and packed → Ready for dispatch |

**Partial Pack Tracking** (e.g., eye-drops: 20-unit pack, issue 2, remain 18):
- System tracks picked_qty, confirmed_qty, and packed_qty separately
- Remaining quantity always displayed

---

### 3. PACKING & DISPATCH — Picker/Admin Role
**When to use**: After picking is complete, preparing for customer dispatch

#### Packing Process:
| Step | Action |
|------|--------|
| 1 | All items picked and checker-confirmed |
| 2 | Click "Pack Order" → Enter pack quantity for each item |
| 2 | Packed quantities are recorded → Items move to "Packed" status |
| 3 | Click "Prepare Dispatch" → System verifies all items are packed |
| 4 | **Generate Challan PDF**: Creates PDF challan for customer |

#### Dispatch Status Indicators:
- **PENDING_PACK**: Not all items packed yet
- **VERIFIED**: All items packed and verified ✓
- **DISPATCHED**: Challan PDF generated and dispatched

---

### 4. BATCH & FEFO EXPIRY — Admin & Superadmin
**When to use**: Monitoring batch expiry and allocation

#### FEFO Allocation Table:
System shows cartons sorted by earliest expiry:

| Batch | Product | Expiry | Available | Location |
|-------|---------|--------|-----------|----------|
| BT-AB-201 | ABOYVIR OINT | 07/28 | 75 | GF-RACK-B-01 |
| BT-AC-552 | ACIMDAY-250 TAB | 04/28 | 200 | BASEMENT-SPACE-C |

**Action**: Always pick from earliest expiry batch first to minimize waste.

---

### 5. RETURN & TRANSFER — Superadmin Only
**When to use**: Handling returns and stock transfers

#### Return Process:
1. Create return entry → Select product and reason
2. System updates stock ledger with RETURN transaction
3. QC hold may be created if quality issue suspected

#### Stock Transfer:
1. Select source and destination locations
2. Transfer quantity between floors/zones
3. Stock ledger records TRANSFER_IN and TRANSFER_OUT

---

### 6. 21 CFR PART 11 AUDIT TRAIL — Superadmin Only
**When to use**: Reviewing complete audit history

#### Filter Options:
- **Action**: Filter by action type (INWARD_GRN_CARTON, PICK_OUTWARD, DISPATCH_OUTWARD, etc.)
- **Operator**: Filter by specific operator username

#### Audit Log Fields:
| Field | Description |
|-------|-------------|
| Timestamp | When the action occurred |
| Action | Type of transaction |
| Qty Changed | Quantity affected |
| Balance After | Stock balance after transaction |
| From/To | Source and destination locations |
| Ref ID | Challan/invoice/reference number |
| Operator | Who performed the action |
| Notes | Additional notes |

**Key Compliance Actions Recorded**:
- INWARD_GRN_CARTON (inward receiving)
- PICK_OUTWARD (picking)
- PICK_RESERVED, PICK_CONFIRMED
- PACKED, VERIFICATION_PASSED/FAILED
- QC_HOLD, QC_RELEASE
- CUSTOMER_RETURN, SUPPLIER_RETURN
- STOCK_ADJUSTMENT, TRANSACTION_REVERSAL

---

### 7. SETTINGS & SYSTEM CONFIGURATION — Superadmin
**When to use**: System configuration

#### System Settings:
| Setting | Value | Description |
|---------|-------|-------------|
| fefo_default_rule | FEFO | Default batch allocation rule |
| near_expiry_threshold_days | 30 | Days before expiry to trigger warning |
| qc_hold_required_for_inward_discrepancy | true | Whether QC approval needed for inward discrepancies |
| separate_picker_checker | true | Whether picker and checker must be different users |

---

## ⚠️ Key Business Rules & Tips

### Warehouse Layout (Multi-Floor)
| Floor | Storage Category | Example Products |
|-------|-----------------|------------------|
| **Basement** | Bulk storage, Tablet storage | Tablets, Capsules |
| **Ground Floor** | Tablet storage, Ointment storage | Ointments, Tablets |
| **1st Floor** | Liquid storage | Liquids, Syrups |
| **3rd Floor** | Surgical storage | Surgical gauze, medical devices |

### Partial Pack Tracking
- **Eye-drops**: 20-unit pack, if issue 2 → remain 18
- **System tracks**: picked_qty, confirmed_qty, packed_qty separately
- **Always check** "Remaining" quantity before picking

### FEFO Rule
- **Always pick from earliest expiry batch first**
- System sorts cartons by expiry date automatically
- Reduces waste and ensures product quality

### QC Holds
- If physical verification shows variance → QC Hold created
- Cannot dispatch until QC hold released
- Superadmin can release QC hold after investigation

### 21 CFR Part 11 Compliance
- **All transactions logged** with timestamp, operator, and action
- **Append-only stock ledger** — cannot delete/modify records
- **Audit trail** available for regulatory inspection
- **Separate picker/checker** required for quality checks

---

## 📋 Daily Workflow Checklist

### For Operators (Shift Start):
- [ ] Login with credentials
- [ ] Verify visible modules based on role
- [ ] Check dashboard for KPIs (total cartons, units, sealed/loose)

### For Pickers (During Shift):
- [ ] Load challan number for customer order
- [ ] Pick items using FEFO allocation
- [ ] Confirm picked quantities (checker role)
- [ ] Pack items into cartons
- [ ] Prepare dispatch and generate challan PDF

### For Superadmin (Daily):
- [ ] Review audit trail for compliance
- [ ] Check near-expiry batches (threshold: 30 days)
- [ ] Configure system settings if needed
- [ ] Manage QC holds and releases

### Shift End:
- [ ] Generate end-of-day report
- [ ] Verify all pending dispatches completed
- [ ] Note any discrepancies or issues
- [ ] Log out properly

---

## 🆘 Troubleshooting Common Issues

| Issue | Solution |
|-------|----------|
| "Cannot find module '@tailwindcss/forms'" | Refresh page; ensure npm install completed |
| Physical verification failing | Check actual vs expected quantity; create QC hold if needed |
| "Insufficient quantity" in carton | Available quantity updated real-time; check other cartons |
| Can't generate challan PDF | Verify all items status = "packed" and "verified" |
| Audit trail not showing | Superadmin role required; check operator permissions |
| Batch not showing in FEFO | Ensure batch has valid expiry date and QC status = RELEASED |

---

## 📞 Support & Contacts

- **System Issues**: Contact IT/superadmin
- **Product/Quantity Discrepancies**: Inform supervisor immediately
- **QC Holds**: Follow QC release workflow; superadmin approval required
- **Login Issues**: Use provided credentials; reset password if locked out

---

**Document Version**: 1.0  
**Care Formulation Labs Pvt. Ltd.**  
**Pharma WMS System**  
**Date**: 2026-12-02

---
*This guide corresponds to the complete Pharma WMS implementation with 22-phase roadmap foundation, including multi-floor warehouse operations, RFID/QR tracking, FEFO batch allocation, partial pack handling, independent checker verification, OCR invoice processing, and 21 CFR Part 11 audit compliance.*