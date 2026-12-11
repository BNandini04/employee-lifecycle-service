# Employee Lifecycle & Expense Service

A local REST API for the employee lifecycle, salary history, documents, expenses, resignation clearance, and monthly expense reporting. It uses SQLite for persistent local data and does not require a cloud database, frontend, or external payment service.

## Features

- Department and employee APIs with sequential, non-reused employee codes and case-insensitive email uniqueness.
- Six onboarding tasks and forward-only activation after checklist completion and verification of ID proof and offer letter.
- Salary assignment, current salary, and paginated salary history with integer-paise calculations and non-overlapping periods.
- Local PDF, JPEG, and PNG document upload, listing, verification, and download.
- Draft expense editing, submission policy checks, approval or rejection, and one-time payment state transition.
- Resignation, withdrawal, four-item exit clearance, and employee exit while retaining financial records.
- Monthly expense summary and transactional audit trail.
- Zod validation, a consistent error envelope, and automated Vitest/Supertest coverage.

## Technology

- **Node.js 22.12 or newer in the 22.x line, 24.x, or 26+ and TypeScript** provide the runtime and compile-time checks.
- **Express 5** keeps the HTTP API small and direct.
- **SQLite and Prisma 6** provide local persistence, typed queries, migrations, and database constraints without a cloud service.
- **Zod** validates request bodies and query parameters.
- **Multer** handles multipart document uploads to local storage.
- **Vitest and Supertest** exercise the API against isolated SQLite databases.

## Prerequisites

- Node.js 22.12 or newer in the 22.x line, 24.x, or 26+
- npm (included with Node.js)

On first startup, the bootstrap checks the Node.js version and installs declared dependencies with `npm ci` when required. The first install needs internet access to download packages from the npm registry. You do not need to create `.env` or install dependencies manually.

## Setup and run

1. Install a supported Node.js version listed above (npm is included).
2. Extract or clone the project.
3. Open a terminal in the project directory.
4. Run:

   ```sh
   npm start
   ```

5. Check the health endpoint:

   ```sh
   curl -sS http://localhost:8080/health
   ```

`npm start` loads `.env` if present, preserves explicitly set environment variables, and defaults to port 8080 and `file:./dev.db`. It installs dependencies if missing, generates Prisma Client, applies pending migrations with `prisma migrate deploy`, builds TypeScript, and starts Express. A missing SQLite database is created by the migrations; startup never resets an existing database. Stop the server with Ctrl-C.

The bootstrap uses Node.js built-in modules and npm's lifecycle executable path for process and dependency resolution. Clean-checkout startup was verified on macOS only; Windows and Linux were not available for execution testing.

## Environment

Environment configuration is optional for `npm start`. To override the defaults, create a `.env` file from these values or set the variables in the parent process:

```dotenv
PORT=8080
DATABASE_URL="file:./dev.db"
DOCUMENT_UPLOAD_DIR=uploads/documents
```

`DATABASE_URL` is the Prisma SQLite URL; with this schema, `file:./dev.db` resolves to `prisma/dev.db`. `DOCUMENT_UPLOAD_DIR` is relative to the project root unless set to an absolute path. Local `.env`, database files, and uploaded files are ignored by Git.

## Database and useful commands

The `npm start` command runs `prisma migrate deploy` automatically. For development with automatic TypeScript reload, use `npm run dev`; direct development commands require `DATABASE_URL` in `.env` or the environment. To create/apply a development migration after changing `prisma/schema.prisma`, run:

```sh
npm run prisma:migrate
```

Generate Prisma Client explicitly with `npm run prisma:generate`. Open the local database in Prisma Studio with:

```sh
npx prisma studio
```

Studio displays the database selected by `DATABASE_URL`; it does not seed or modify data unless you make changes in the UI.

Run the automated suite with `npm test`. Tests use per-run SQLite databases and temporary upload directories.

## Five-line code map

- `src/app.ts` — Express setup, health check, API router mounting, and error middleware.
- `src/modules/` — Route handlers, Zod schemas, and services for each business area.
- `src/config/`, `src/middleware/`, and `src/utils/` — Environment, Prisma, shared errors, dates, IDs, and pagination.
- `prisma/` — Relational schema and ordered SQLite migrations, including integrity triggers.
- `tests/` — API integration tests using per-run SQLite databases and temporary upload directories.

## API reference

Base URL: `http://localhost:8080`. API responses use snake_case. Lists return `data` and `meta` (`page`, `page_size`, `total`); errors return `error` with `code`, `message`, and `details`. Business dates use `YYYY-MM-DD`; timestamps are UTC RFC 3339. Money is stored as integer paise and returned as INR JSON numbers.

Pagination defaults to `page=1` and `page_size=20`, with a maximum page size of 100. Relevant values are: employment type `FULL_TIME` or `INTERN`; employee status `ONBOARDING`, `ACTIVE`, or `RESIGNED` (service-managed); onboarding codes `ID_VERIFICATION`, `OFFER_LETTER_SIGNED`, `BANK_DETAILS`, `TAX_FORMS`, `ASSET_ALLOCATION`, `INDUCTION`; document types `ID_PROOF`, `OFFER_LETTER`, `RESIGNATION_LETTER`, `EXPENSE_RECEIPT`, `OTHER`; document status `PENDING`, `VERIFIED`, `REJECTED`; expense categories `TRAVEL`, `MEALS`, `EQUIPMENT`, `SOFTWARE`, `OTHER`; expense status `DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`, `PAID`; resignation status `CLEARANCE_PENDING`, `WITHDRAWN`, `EXITED`; clearance codes `ASSET_RETURN`, `KNOWLEDGE_TRANSFER`, `EXIT_INTERVIEW`, `FINAL_SETTLEMENT`; clearance status `PENDING` or `COMPLETED`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check. |
| POST | `/api/v1/departments` | Create a department. |
| GET | `/api/v1/departments` | List departments with pagination. |
| POST | `/api/v1/employees` | Create an ONBOARDING employee and six tasks. |
| GET | `/api/v1/employees` | List employees; supports `page`, `page_size`, `status`, `department_id`, and `q`. |
| GET | `/api/v1/employees/:id` | Get an employee. |
| PATCH | `/api/v1/employees/:id` | Update editable employee fields. |
| DELETE | `/api/v1/employees/:id` | Soft-delete an ONBOARDING employee. |
| GET | `/api/v1/employees/:id/onboarding` | Get the six onboarding tasks. |
| PATCH | `/api/v1/employees/:id/onboarding/tasks/:code` | Update a task to `PENDING` or `COMPLETED`. |
| POST | `/api/v1/employees/:id/salary` | Assign or revise salary. |
| GET | `/api/v1/employees/:id/salary` | Get salary effective on the current business date; 404 if none is effective. |
| GET | `/api/v1/employees/:id/salary/history` | List salary periods, including future periods. |
| POST | `/api/v1/employees/:id/documents` | Upload PDF, JPEG, or PNG up to 5 MB (`file`, `doc_type` multipart fields). |
| GET | `/api/v1/employees/:id/documents` | List employee documents; optional `status` and `doc_type` filters. |
| PATCH | `/api/v1/documents/:id` | Verify or reject a pending document. |
| GET | `/api/v1/documents/:id/download` | Download the stored document. |
| POST | `/api/v1/employees/:id/expenses` | Create a DRAFT expense. |
| GET | `/api/v1/employees/:id/expenses` | List expenses; optional `status` and `category` filters. |
| GET | `/api/v1/expenses/:id` | Get an expense. |
| PATCH | `/api/v1/expenses/:id` | Edit a DRAFT expense. |
| DELETE | `/api/v1/expenses/:id` | Delete a DRAFT expense. |
| POST | `/api/v1/expenses/:id/submit` | Submit a draft for review and check receipt/policy limits. |
| POST | `/api/v1/expenses/:id/approve` | Approve a submitted expense. |
| POST | `/api/v1/expenses/:id/reject` | Reject a submitted expense. |
| POST | `/api/v1/expenses/:id/pay` | Mark an approved expense as paid once. |
| POST | `/api/v1/employees/:id/resignation` | Create a resignation and four pending clearance tasks. |
| GET | `/api/v1/employees/:id/resignation` | Get the current or most recent resignation and clearance. |
| POST | `/api/v1/resignations/:id/withdraw` | Withdraw a pending resignation. |
| POST | `/api/v1/resignations/:id/exit` | Exit an employee after all clearances are complete. |
| PATCH | `/api/v1/resignations/:id/clearance/:code` | Update a clearance item. |
| GET | `/api/v1/reports/expenses/summary?month=YYYY-MM` | Return `month`, `currency`, total and paid totals, and `by_status`/`by_category` counts and amounts. |

## API examples

Examples assume the server is running and use `curl`. Substitute IDs from prior response `data` objects. JSON responses are wrapped in `{"data":...}` except the health response; errors use the documented `error` envelope.

Create a department and an employee:

```sh
curl -sS -X POST http://localhost:8080/api/v1/departments \
  -H 'Content-Type: application/json' \
  -d '{"name":"Engineering"}'

# Copy data.id from the department response into this variable.
DEPARTMENT_ID='<department id from data.id>'
curl -sS -X POST http://localhost:8080/api/v1/employees \
  -H 'Content-Type: application/json' \
  -d '{"first_name":"Asha","last_name":"Rao","email":"asha.rao@example.com","phone":"+919876543210","department_id":"'"$DEPARTMENT_ID"'","designation":"Backend Engineer","date_of_joining":"2025-01-15","employment_type":"FULL_TIME"}'
```

Set `EMPLOYEE_ID` to the employee response ID (`data.id`). The employee starts as `ONBOARDING`; status and employee code are assigned by the service. Upload and verify the two documents required for activation:

```sh
EMPLOYEE_ID='<employee id from data.id>'
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/documents \
  -F 'doc_type=ID_PROOF' -F 'file=@./id-proof.pdf'
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/documents \
  -F 'doc_type=OFFER_LETTER' -F 'file=@./offer-letter.pdf'

ID_DOCUMENT_ID='<ID_PROOF document id from data.id>'
OFFER_DOCUMENT_ID='<OFFER_LETTER document id from data.id>'
curl -sS -X PATCH http://localhost:8080/api/v1/documents/$ID_DOCUMENT_ID \
  -H 'Content-Type: application/json' \
  -d '{"status":"VERIFIED","verified_by":"hr-reviewer-7"}'
curl -sS -X PATCH http://localhost:8080/api/v1/documents/$OFFER_DOCUMENT_ID \
  -H 'Content-Type: application/json' \
  -d '{"status":"VERIFIED","verified_by":"hr-reviewer-7"}'
```

Complete all six task codes. Each update uses `{"status":"COMPLETED"}`; after the last task and both document verifications, the employee becomes `ACTIVE`:

```sh
for code in ID_VERIFICATION OFFER_LETTER_SIGNED BANK_DETAILS TAX_FORMS ASSET_ALLOCATION INDUCTION; do
  curl -sS -X PATCH "http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/onboarding/tasks/$code" \
    -H 'Content-Type: application/json' -d '{"status":"COMPLETED"}'
done
```

Assign salary. `effective_from` must be on or after the employee's joining date. Computed values (`gross`, `net`, `annual_ctc`) are returned, not accepted as request fields.

```sh
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/salary \
  -H 'Content-Type: application/json' \
  -d '{"base":100000,"hra":20000,"special_allowance":10000,"pf_deduction":5000,"tax_deduction":5000,"effective_from":"2026-01-15"}'
```

Create an expense with a receipt, then submit it. Expense dates must be today or within the prior 90 calendar days in the `Asia/Kolkata` business timezone. For this example, choose a recent valid date:

```sh
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/documents \
  -F 'doc_type=EXPENSE_RECEIPT' -F 'file=@./receipt.pdf'
RECEIPT_ID='<EXPENSE_RECEIPT document id from data.id>'

EXPENSE_DATE="$(TZ=Asia/Kolkata date +%F)"
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/expenses \
  -H 'Content-Type: application/json' \
  -d '{"category":"TRAVEL","amount":6200,"currency":"INR","expense_date":"'"$EXPENSE_DATE"'","description":"Client visit in Pune","receipt_document_id":"'"$RECEIPT_ID"'"}'
# Set EXPENSE_ID from the expense response.
EXPENSE_ID='<expense id from data.id>'
curl -sS -X POST http://localhost:8080/api/v1/expenses/$EXPENSE_ID/submit \
  -H 'Content-Type: application/json' -d '{}'
```

Approval requires `approver_id` to identify a different existing, non-deleted employee. Set `APPROVER_ID` to that employee's ID. For example, create a second employee and use its `data.id`. Then approve and pay:

```sh
APPROVER_ID='<different existing employee id>'
curl -sS -X POST http://localhost:8080/api/v1/expenses/$EXPENSE_ID/approve \
  -H 'Content-Type: application/json' \
  -d '{"approver_id":"'"$APPROVER_ID"'"}'
curl -sS -X POST http://localhost:8080/api/v1/expenses/$EXPENSE_ID/pay \
  -H 'Content-Type: application/json' -d '{}'
```

Resignation requires an `ACTIVE` employee and a verified `RESIGNATION_LETTER` document belonging to that employee. Upload and verify that letter:

```sh
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/documents \
  -F 'doc_type=RESIGNATION_LETTER' -F 'file=@./resignation-letter.pdf'
RESIGNATION_LETTER_ID='<RESIGNATION_LETTER document id from data.id>'
curl -sS -X PATCH http://localhost:8080/api/v1/documents/$RESIGNATION_LETTER_ID \
  -H 'Content-Type: application/json' \
  -d '{"status":"VERIFIED","verified_by":"hr-reviewer-7"}'
```

The notice example below is 30 calendar days. Then complete each clearance code before exiting:

```sh
curl -sS -X POST http://localhost:8080/api/v1/employees/$EMPLOYEE_ID/resignation \
  -H 'Content-Type: application/json' \
  -d '{"resignation_date":"2026-10-01","last_working_date":"2026-10-31"}'
RESIGNATION_ID='<resignation id from data.id>'
for code in ASSET_RETURN KNOWLEDGE_TRANSFER EXIT_INTERVIEW FINAL_SETTLEMENT; do
  curl -sS -X PATCH "http://localhost:8080/api/v1/resignations/$RESIGNATION_ID/clearance/$code" \
    -H 'Content-Type: application/json' -d '{"status":"COMPLETED"}'
done
curl -sS -X POST http://localhost:8080/api/v1/resignations/$RESIGNATION_ID/exit \
  -H 'Content-Type: application/json' -d '{}'
```

## Known limitations

- The API has no authentication or role-based authorization. `verified_by` and audit actor IDs are recorded only when supplied; they are not authenticated identities.
- Files are stored locally. Use trusted file access controls and backups; there is no cloud storage or malware scanning.
- Payment records a transactional database state change; it does not transfer funds.
- Monthly category limits are enforced per employee, category, and month. The assignment does not clarify whether limits should instead be company-wide.
- Business-date checks use `Asia/Kolkata`.
- Employee deletion is a soft delete. Onboarding tasks and unreferenced documents are removed, but documents linked to expense or resignation history are preserved to protect that history; this differs from the assignment's literal document-cascade rule.
- The service has no frontend, OpenAPI document, seed data, or production deployment configuration.
- The clean-checkout startup was executed on macOS only; Windows and Linux compatibility is implemented with Node.js APIs but not execution-tested here.
