# Decisions

## Schema and why

The service uses relational SQLite tables for departments, employees, onboarding tasks, salary periods, documents, expenses, resignations, exit clearances, and audit events. Foreign keys and unique indexes keep ownership and lifecycle relationships explicit. Database triggers protect rules that Prisma cannot express directly, including non-overlapping salary periods and one-time expense payment. Prisma 6 supplies typed access and versioned migrations while SQLite keeps setup local and repeatable.

Salary revisions add rows so salary components remain historical; only the prior open period's `effective_to` is closed. Expenses move through `DRAFT`, `SUBMITTED`, `APPROVED` or `REJECTED`, and `PAID`. Documents are verified through a one-way transition from `PENDING`, and required verified documents gate activation and resignation. Resignations keep their four clearance rows and exit history. Audit rows are written with successful critical transactions.

## Money handling

Money is stored as integer paise to avoid binary floating-point arithmetic in persistence and calculations. Salary JSON inputs are INR numbers with at most two decimal places; the service converts them to paise, calculates gross, net, and annual CTC as integers, then returns INR JSON numbers by dividing by 100. JSON numbers do not preserve insignificant trailing zeroes, so display formatting belongs to a client.

## Simplicity and limits

Documents use generated filenames in local storage, without cloud storage or malware scanning. There is no authentication or role system. A supplied verifier or actor identifier is recorded when available, but the service cannot authenticate it; audit actor identity is optional. Monthly expense caps are interpreted per employee, category, and calendar month. Business-date checks use `Asia/Kolkata`. Payment is an atomic database transition, not a bank transfer.

Onboarding employees are soft-deleted so employee codes are never reused and financial history remains attached. Onboarding tasks and unreferenced documents/files are removed; documents referenced by expenses or resignations are preserved. This intentionally differs from the assignment's literal document cascade so deletion does not erase financial or exit evidence.

Self-rejection is blocked under the same reviewer-differs-from-claimant rule used for self-approval. Draft expense submission is blocked after resignation; only claims already submitted can continue through review and payment. These choices follow the assignment's wording that post-exit submitted claims may be processed, and the earlier explicit expense lifecycle requirement.

## With four more hours

I would add authentication and role-based authorization, test concurrency and startup on more platforms, harden local file access and retention, and resolve the open policy questions around verifier identity, monthly cap scope, and deletion of linked documents. I would also add a clean-checkout test in CI. This is an assessed local API, not a production-ready service.
