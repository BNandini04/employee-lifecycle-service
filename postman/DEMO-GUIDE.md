# Interview Demo Guide

This collection reflects the existing Express routes, Zod schemas, service rules, and automated tests. It uses Postman Collection Schema v2.1. Run it in order against a clean isolated database if you want the exact final report values.

## Import into Postman

1. Start the application from the repository root with `npm start`.
2. In Postman, choose **Import** and import:
   - `postman/Employee-Lifecycle-Demo.postman_collection.json`
   - `postman/Employee-Lifecycle-Demo.postman_environment.json`
3. Select **Employee Lifecycle Demo (Local)**. The environment's `base_url` defaults to `http://localhost:8081`.
4. The collection captures every generated ID from successful `response.data.id` values. It creates a new `run_id` on a full run and uses it in department names and emails. Negative requests have no capture script, so they cannot replace valid IDs.

## Separate demonstration database

Do not use your existing development database if you need the clean-run report assertion. Stop the usual server and start the service from the project root with a new SQLite filename and an isolated upload directory:

```sh
PORT=8081 DATABASE_URL="file:./interview-demo.db" DOCUMENT_UPLOAD_DIR="uploads/interview-demo" npm start
```

Windows PowerShell:

```powershell
$env:PORT = "8081"
$env:DATABASE_URL = "file:./interview-demo.db"
$env:DOCUMENT_UPLOAD_DIR = "uploads/interview-demo"
npm start
```

Prisma resolves the relative SQLite URL to `prisma/interview-demo.db`. Set Postman environment `base_url` to `http://localhost:8081`. Startup applies migrations without resetting an existing database. For a clean exact-total rerun, use a new database filename; do not reset or delete data you want to keep.

## Configure the synthetic sample files

Five bundled PDFs are synthetic placeholders marked as not real records. Multipart upload requests use the implemented fields `doc_type` (text) and `file` (file). The collection stores relative file paths below `postman/sample-documents/`. Postman may require a manual file selection after import or on another computer:

- `ID_PROOF`: `id-proof.pdf`
- `OFFER_LETTER`: `offer-letter.pdf`
- `EXPENSE_RECEIPT`: `travel-receipt-7500.pdf` and `travel-receipt-limit.pdf`
- `RESIGNATION_LETTER`: `resignation-letter.pdf`

If a request shows no file selected, open **Body → form-data**, keep `doc_type` as text, click the `file` value, and select the matching file from `postman/sample-documents/`. Repeat for each upload request. No personal or existing uploaded document is used.

## Exact request execution order and expected responses

Run from folder 01 through 11, top to bottom. This is the Postman Runner order. Every request asserts its expected HTTP status. Successful responses check the data envelope and request-specific response fields or business rule; negative cases assert the exact error code and standard error envelope.

### 01 — Health Check

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 01.01 Check application health | GET | 200 | Response/business rule: 01.01 Check application health |

### 02 — Department Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 02.01 Create department | POST | 201 | Response has data envelope; Response/business rule: 02.01 Create department |
| 02.02 Retrieve departments with pagination | GET | 200 | Response has data envelope; Response/business rule: 02.02 Retrieve departments with pagination |

### 03 — Employee Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 03.01 Create manager | POST | 201 | Response has data envelope; Response/business rule: 03.01 Create manager |
| 03.02 Create employee | POST | 201 | Response has data envelope; Response/business rule: 03.02 Create employee |
| 03.03 Retrieve all employees | GET | 200 | Response has data envelope; Response/business rule: 03.03 Retrieve all employees |
| 03.04 Retrieve employee by ID | GET | 200 | Response has data envelope; Response/business rule: 03.04 Retrieve employee by ID |
| 03.05 Update employee designation | PATCH | 200 | Response has data envelope; Response/business rule: 03.05 Update employee designation |
| 03.06 Test employee filters and pagination | GET | 200 | Response has data envelope; Response/business rule: 03.06 Test employee filters and pagination |
| 03.07 Test duplicate email prevention | POST | 409 (`DUPLICATE_EMAIL`) | Error code `DUPLICATE_EMAIL`. |
| 03.08 Create a separate temporary employee | POST | 201 | Response has data envelope; Response/business rule: 03.08 Create a separate temporary employee |
| 03.09 Delete temporary employee | DELETE | 204 |  |
| 03.10 Verify deleted employee returns 404 | GET | 404 (`RESOURCE_NOT_FOUND`) | Error code `RESOURCE_NOT_FOUND`. |

### 04 — Onboarding Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 04.01 Retrieve onboarding checklist | GET | 200 | Response has data envelope; Response/business rule: 04.01 Retrieve onboarding checklist |
| 04.02 Complete ID_VERIFICATION | PATCH | 200 | Response has data envelope; Response/business rule: 04.02 Complete ID_VERIFICATION |
| 04.03 Complete OFFER_LETTER_SIGNED | PATCH | 200 | Response has data envelope; Response/business rule: 04.03 Complete OFFER_LETTER_SIGNED |
| 04.04 Complete BANK_DETAILS | PATCH | 200 | Response has data envelope; Response/business rule: 04.04 Complete BANK_DETAILS |
| 04.05 Complete TAX_FORMS | PATCH | 200 | Response has data envelope; Response/business rule: 04.05 Complete TAX_FORMS |
| 04.06 Complete ASSET_ALLOCATION | PATCH | 200 | Response has data envelope; Response/business rule: 04.06 Complete ASSET_ALLOCATION |
| 04.07 Complete INDUCTION | PATCH | 200 | Response has data envelope; Response/business rule: 04.07 Complete INDUCTION |
| 04.08 Verify employee remains ONBOARDING before document verification | GET | 200 | Response has data envelope; Response/business rule: 04.08 Verify employee remains ONBOARDING before document verification |

### 05 — Document Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 05.01 Upload ID_PROOF | POST | 201 | Response has data envelope; Response/business rule: 05.01 Upload ID_PROOF |
| 05.02 Upload OFFER_LETTER | POST | 201 | Response has data envelope; Response/business rule: 05.02 Upload OFFER_LETTER |
| 05.03 Retrieve employee documents | GET | 200 | Response has data envelope; Response/business rule: 05.03 Retrieve employee documents |
| 05.04 Verify ID proof | PATCH | 200 | Response has data envelope; Response/business rule: 05.04 Verify ID proof |
| 05.05 Verify offer letter | PATCH | 200 | Response has data envelope; Response/business rule: 05.05 Verify offer letter |
| 05.06 Download ID proof | GET | 200 | PDF download body and content type; Response/business rule: 05.06 Download ID proof |
| 05.07 Verify employee automatically becomes ACTIVE | GET | 200 | Response has data envelope; Response/business rule: 05.07 Verify employee automatically becomes ACTIVE |

### 06 — Salary Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 06.01 Assign initial salary | POST | 201 | Response has data envelope; Response/business rule: 06.01 Assign initial salary |
| 06.02 Retrieve current salary | GET | 200 | Response has data envelope; Response/business rule: 06.02 Retrieve current salary |
| 06.03 Revise salary | POST | 201 | Response has data envelope; Response/business rule: 06.03 Revise salary |
| 06.04 Retrieve salary history | GET | 200 | Response has data envelope; Response/business rule: 06.04 Retrieve salary history |
| 06.05 Test overlapping salary period prevention | POST | 409 (`SALARY_PERIOD_OVERLAP`) | Error code `SALARY_PERIOD_OVERLAP`. |

### 07 — Expense Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 07.01 Create TRAVEL expense INR 3500 | POST | 201 | Response has data envelope; Response/business rule: 07.01 Create TRAVEL expense INR 3500 |
| 07.02 Retrieve employee expenses | GET | 200 | Response has data envelope; Response/business rule: 07.02 Retrieve employee expenses |
| 07.03 Retrieve individual expense | GET | 200 | Response has data envelope; Response/business rule: 07.03 Retrieve individual expense |
| 07.04 Update draft expense to INR 4000 | PATCH | 200 | Response has data envelope; Response/business rule: 07.04 Update draft expense to INR 4000 |
| 07.05 Submit TRAVEL expense | POST | 200 | Response has data envelope; Response/business rule: 07.05 Submit TRAVEL expense |
| 07.06 Attempt to modify submitted expense | PATCH | 409 (`INVALID_STATUS_TRANSITION`) | Error code `INVALID_STATUS_TRANSITION`. |
| 07.07 Test self-approval prevention | POST | 403 (`SELF_APPROVAL`) | Error code `SELF_APPROVAL`. |
| 07.08 Approve expense using manager | POST | 200 | Response has data envelope; Response/business rule: 07.08 Approve expense using manager |
| 07.09 Pay expense | POST | 200 | Response has data envelope; Response/business rule: 07.09 Pay expense |
| 07.10 Attempt duplicate payment | POST | 409 (`INVALID_STATUS_TRANSITION`) | Error code `INVALID_STATUS_TRANSITION`. |
| 07.11 Create MEALS expense INR 2500 | POST | 201 | Response has data envelope; Response/business rule: 07.11 Create MEALS expense INR 2500 |
| 07.12 Submit MEALS expense | POST | 200 | Response has data envelope; Response/business rule: 07.12 Submit MEALS expense |
| 07.13 Reject MEALS expense | POST | 200 | Response has data envelope; Response/business rule: 07.13 Reject MEALS expense |
| 07.14 Attempt to pay rejected expense | POST | 409 (`INVALID_STATUS_TRANSITION`) | Error code `INVALID_STATUS_TRANSITION`. |
| 07.15 Create SOFTWARE draft INR 1500 | POST | 201 | Response has data envelope; Response/business rule: 07.15 Create SOFTWARE draft INR 1500 |
| 07.16 Delete SOFTWARE draft | DELETE | 204 |  |
| 07.17 Verify deleted expense returns 404 | GET | 404 (`RESOURCE_NOT_FOUND`) | Error code `RESOURCE_NOT_FOUND`. |
| 07.18 Attempt to delete rejected expense | DELETE | 409 (`INVALID_STATUS_TRANSITION`) | Error code `INVALID_STATUS_TRANSITION`. |
| 07.19 Create TRAVEL expense INR 7500 without receipt | POST | 201 | Response has data envelope; Response/business rule: 07.19 Create TRAVEL expense INR 7500 without receipt |
| 07.20 Attempt submission without required receipt | POST | 422 (`RECEIPT_REQUIRED`) | Error code `RECEIPT_REQUIRED`. |
| 07.21 Upload first EXPENSE_RECEIPT | POST | 201 | Response has data envelope; Response/business rule: 07.21 Upload first EXPENSE_RECEIPT |
| 07.22 Attach receipt to INR 7500 expense | PATCH | 200 | Response has data envelope; Response/business rule: 07.22 Attach receipt to INR 7500 expense |
| 07.23 Submit INR 7500 expense successfully | POST | 200 | Response has data envelope; Response/business rule: 07.23 Submit INR 7500 expense successfully |
| 07.24 Keep INR 7500 claim submitted for post-resignation processing | GET | 200 | Response has data envelope; Response/business rule: 07.24 Keep INR 7500 claim submitted for post-resignation processing |
| 07.25 Upload second EXPENSE_RECEIPT | POST | 201 | Response has data envelope; Response/business rule: 07.25 Upload second EXPENSE_RECEIPT |
| 07.26 Create TRAVEL expense INR 40000 with separate receipt | POST | 201 | Response has data envelope; Response/business rule: 07.26 Create TRAVEL expense INR 40000 with separate receipt |
| 07.27 Attempt submission above TRAVEL monthly cap | POST | 422 (`POLICY_LIMIT_EXCEEDED`) | Error code `POLICY_LIMIT_EXCEEDED`. |
| 07.28 Test future expense date validation | POST | 400 (`VALIDATION_ERROR`) | Error code `VALIDATION_ERROR`. |
| 07.29 Test expense date older than 90 days | POST | 400 (`VALIDATION_ERROR`) | Error code `VALIDATION_ERROR`. |

### 08 — Resignation Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 08.01 Upload RESIGNATION_LETTER | POST | 201 | Response has data envelope; Response/business rule: 08.01 Upload RESIGNATION_LETTER |
| 08.02 Attempt resignation before verifying letter | POST | 422 (`RESIGNATION_LETTER_REQUIRED`) | Error code `RESIGNATION_LETTER_REQUIRED`. |
| 08.03 Verify resignation letter | PATCH | 200 | Response has data envelope; Response/business rule: 08.03 Verify resignation letter |
| 08.04 Test insufficient 10-day notice | POST | 422 (`NOTICE_PERIOD_SHORT`) | Error code `NOTICE_PERIOD_SHORT`. |
| 08.05 Create valid resignation with 30 days notice | POST | 201 | Response has data envelope; Response/business rule: 08.05 Create valid resignation with 30 days notice |
| 08.06 Attempt duplicate active resignation | POST | 409 (`RESIGNATION_EXISTS`) | Error code `RESIGNATION_EXISTS`. |
| 08.07 Retrieve resignation details | GET | 200 | Response has data envelope; Response/business rule: 08.07 Retrieve resignation details |
| 08.08 Attempt exit before clearance completion | POST | 409 (`EXIT_NOT_READY`) | Error code `EXIT_NOT_READY`. |
| 08.09 Withdraw resignation | POST | 200 | Response has data envelope; Response/business rule: 08.09 Withdraw resignation |
| 08.10 Verify employee remains ACTIVE after withdrawal | GET | 200 | Response has data envelope; Response/business rule: 08.10 Verify employee remains ACTIVE after withdrawal |
| 08.11 Create new resignation and replace resignation_id | POST | 201 | Response has data envelope; Response/business rule: 08.11 Create new resignation and replace resignation_id |

### 09 — Exit Clearance Management

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 09.01 Complete ASSET_RETURN | PATCH | 200 | Response has data envelope; Response/business rule: 09.01 Complete ASSET_RETURN |
| 09.02 Complete KNOWLEDGE_TRANSFER | PATCH | 200 | Response has data envelope; Response/business rule: 09.02 Complete KNOWLEDGE_TRANSFER |
| 09.03 Complete EXIT_INTERVIEW | PATCH | 200 | Response has data envelope; Response/business rule: 09.03 Complete EXIT_INTERVIEW |
| 09.04 Complete FINAL_SETTLEMENT | PATCH | 200 | Response has data envelope; Response/business rule: 09.04 Complete FINAL_SETTLEMENT |
| 09.05 Retrieve resignation and verify all four clearance tasks | GET | 200 | Response has data envelope; Response/business rule: 09.05 Retrieve resignation and verify all four clearance tasks |
| 09.06 Complete employee exit | POST | 200 | Response has data envelope; Response/business rule: 09.06 Complete employee exit |
| 09.07 Verify employee status becomes RESIGNED | GET | 200 | Response has data envelope; Response/business rule: 09.07 Verify employee status becomes RESIGNED |

### 10 — Post-Resignation Business Rules

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 10.01 Attempt to modify resigned employee | PATCH | 409 (`EMPLOYEE_INACTIVE`) | Error code `EMPLOYEE_INACTIVE`. |
| 10.02 Attempt new salary assignment after exit | POST | 409 (`EMPLOYEE_INACTIVE`) | Error code `EMPLOYEE_INACTIVE`. |
| 10.03 Attempt new expense creation after exit | POST | 409 (`EMPLOYEE_INACTIVE`) | Error code `EMPLOYEE_INACTIVE`. |
| 10.04 Approve previously submitted INR 7500 expense | POST | 200 | Response has data envelope; Response/business rule: 10.04 Approve previously submitted INR 7500 expense |
| 10.05 Pay previously approved INR 7500 expense | POST | 200 | Response has data envelope; Response/business rule: 10.05 Pay previously approved INR 7500 expense |

### 11 — Reports

| Request (Runner order) | Method | Expected HTTP | Response assertion |
| --- | --- | --- | --- |
| 11.01 Retrieve monthly expense summary | GET | 200 | Response has data envelope; Response/business rule: 11.01 Retrieve monthly expense summary |
| 11.02 Validate clean-demo claim and paid totals | GET | 200 | Response has data envelope; Response/business rule: 11.02 Validate clean-demo claim and paid totals |

## Short 25–30 minute interview demonstration

1. **2 min:** health, create a department, list departments.
2. **3 min:** create manager and employee; show employee code, manager relationship, filters, duplicate-email conflict, and the temporary employee's soft deletion.
3. **4 min:** complete six onboarding tasks; show the employee stays ONBOARDING before the required document verifications.
4. **2 min:** upload and verify ID proof and offer letter; retrieve the employee and show automatic ACTIVE status.
5. **3 min:** assign salary, explain gross/net/annual CTC, create a future revision, and inspect preserved salary history.
6. **6 min:** create/edit/submit the travel claim, show self-approval denial, approval/payment and duplicate-payment rejection; show receipt requirement, rejected claim, and monthly cap.
7. **5 min:** show resignation letter and notice validation, create/withdraw/recreate resignation, complete four clearances, and exit.
8. **3 min:** show post-exit restrictions, process the previously submitted expense, then show the monthly report.

## Run with Postman Collection Runner

1. Confirm the API is listening on the selected `base_url`.
2. Select this collection, choose **Run**, select the matching environment, and run one iteration from the first folder with request order enabled.
3. Resolve any local file access prompts. If imported file paths are blank, reselect each sample PDF as described above.
4. Expected negative rules (duplicate email, self-approval, duplicate payment, missing receipt, cap exceeded, short notice, etc.) should pass as tests because their error statuses and codes are asserted.
5. The final exact report assertion expects **4 claims / INR 54,000 claimed / 2 paid claims / INR 11,500 paid**. It requires an otherwise empty demo database and one complete run. Since the report is global for that month, another run on the same DB adds new claims and changes totals. Start with a new DB filename to repeat the exact demo.

## Prisma Studio, audit logs, and automated tests

- Stop the API, then inspect the demo DB with `DATABASE_URL="file:./interview-demo.db" npx prisma studio`. In PowerShell set `$env:DATABASE_URL` before running `npx prisma studio`. Prisma resolves the file under `prisma/`.
- In Prisma Studio, inspect `AuditLog` for successful actions and `Expense`, `Salary`, `Resignation`, and `ExitClearance` for persisted records. The service has no audit-log endpoint.
- Run the automated suite from the project root with `npm test`; tests use an isolated SQLite DB and upload directories.

## Implementation notes for the demo

- `verified_by` is a non-empty verifier label, not an authenticated identity. Approver IDs must reference an existing employee.
- Expense approval/rejection and payment remain available for historical claims after employee exit; new expense creation and draft submission are blocked after resignation.
- The salary revision uses tomorrow's effective date so the initial salary stays current today. All five demo expense operations use the current Asia/Kolkata date, including claims intentionally rejected by policy.
- Monthly caps are per employee, category, and calendar month. The collection demonstrates the INR 50,000 TRAVEL cap.

