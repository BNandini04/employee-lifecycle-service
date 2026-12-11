-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "deletedAt" DATETIME;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "verifiedById" TEXT,
    "verifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Document_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Document_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "Employee" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Document" ("createdAt", "employeeId", "fileName", "fileSize", "id", "mimeType", "status", "storagePath", "type", "updatedAt", "verifiedAt", "verifiedById") SELECT "createdAt", "employeeId", "fileName", "fileSize", "id", "mimeType", "status", "storagePath", "type", "updatedAt", "verifiedAt", "verifiedById" FROM "Document";
DROP TABLE "Document";
ALTER TABLE "new_Document" RENAME TO "Document";
CREATE INDEX "Document_employeeId_status_idx" ON "Document"("employeeId", "status");
CREATE INDEX "Document_verifiedById_idx" ON "Document"("verifiedById");
CREATE TABLE "new_ExitClearance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "resignationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExitClearance_resignationId_fkey" FOREIGN KEY ("resignationId") REFERENCES "Resignation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ExitClearance" ("code", "completedAt", "createdAt", "id", "resignationId", "status", "updatedAt") SELECT "code", "completedAt", "createdAt", "id", "resignationId", "status", "updatedAt" FROM "ExitClearance";
DROP TABLE "ExitClearance";
ALTER TABLE "new_ExitClearance" RENAME TO "ExitClearance";
CREATE INDEX "ExitClearance_status_idx" ON "ExitClearance"("status");
CREATE UNIQUE INDEX "ExitClearance_resignationId_code_key" ON "ExitClearance"("resignationId", "code");
CREATE TABLE "new_Expense" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "expenseDate" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "receiptDocumentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approverId" TEXT,
    "rejectionReason" TEXT,
    "submittedAt" DATETIME,
    "approvedAt" DATETIME,
    "paidAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Expense_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Expense_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "Employee" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Expense_receiptDocumentId_fkey" FOREIGN KEY ("receiptDocumentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Expense" ("amount", "approvedAt", "approverId", "category", "createdAt", "currency", "description", "employeeId", "expenseDate", "id", "paidAt", "receiptDocumentId", "rejectionReason", "status", "submittedAt", "updatedAt") SELECT "amount", "approvedAt", "approverId", "category", "createdAt", "currency", "description", "employeeId", "expenseDate", "id", "paidAt", "receiptDocumentId", "rejectionReason", "status", "submittedAt", "updatedAt" FROM "Expense";
DROP TABLE "Expense";
ALTER TABLE "new_Expense" RENAME TO "Expense";
CREATE UNIQUE INDEX "Expense_receiptDocumentId_key" ON "Expense"("receiptDocumentId");
CREATE INDEX "Expense_employeeId_status_idx" ON "Expense"("employeeId", "status");
CREATE INDEX "Expense_expenseDate_idx" ON "Expense"("expenseDate");
CREATE INDEX "Expense_approverId_idx" ON "Expense"("approverId");
CREATE TABLE "new_OnboardingTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OnboardingTask_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_OnboardingTask" ("code", "completedAt", "createdAt", "employeeId", "id", "status", "updatedAt") SELECT "code", "completedAt", "createdAt", "employeeId", "id", "status", "updatedAt" FROM "OnboardingTask";
DROP TABLE "OnboardingTask";
ALTER TABLE "new_OnboardingTask" RENAME TO "OnboardingTask";
CREATE INDEX "OnboardingTask_status_idx" ON "OnboardingTask"("status");
CREATE UNIQUE INDEX "OnboardingTask_employeeId_code_key" ON "OnboardingTask"("employeeId", "code");
CREATE TABLE "new_Resignation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "resignationDate" TEXT NOT NULL,
    "lastWorkingDate" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CLEARANCE_PENDING',
    "resignationLetterId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Resignation_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Resignation_resignationLetterId_fkey" FOREIGN KEY ("resignationLetterId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Resignation" ("createdAt", "employeeId", "id", "lastWorkingDate", "resignationDate", "resignationLetterId", "status", "updatedAt") SELECT "createdAt", "employeeId", "id", "lastWorkingDate", "resignationDate", "resignationLetterId", "status", "updatedAt" FROM "Resignation";
DROP TABLE "Resignation";
ALTER TABLE "new_Resignation" RENAME TO "Resignation";
CREATE UNIQUE INDEX "Resignation_resignationLetterId_key" ON "Resignation"("resignationLetterId");
CREATE INDEX "Resignation_employeeId_status_idx" ON "Resignation"("employeeId", "status");
CREATE TABLE "new_Salary" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "base" INTEGER NOT NULL,
    "hra" INTEGER NOT NULL,
    "specialAllowance" INTEGER NOT NULL,
    "pfDeduction" INTEGER NOT NULL,
    "taxDeduction" INTEGER NOT NULL,
    "grossSalary" INTEGER NOT NULL,
    "netSalary" INTEGER NOT NULL,
    "annualCtc" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "effectiveFrom" TEXT NOT NULL,
    "effectiveTo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Salary_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Salary" ("annualCtc", "base", "createdAt", "currency", "effectiveFrom", "effectiveTo", "employeeId", "grossSalary", "hra", "id", "netSalary", "pfDeduction", "specialAllowance", "taxDeduction", "updatedAt") SELECT "annualCtc", "base", "createdAt", "currency", "effectiveFrom", "effectiveTo", "employeeId", "grossSalary", "hra", "id", "netSalary", "pfDeduction", "specialAllowance", "taxDeduction", "updatedAt" FROM "Salary";
DROP TABLE "Salary";
ALTER TABLE "new_Salary" RENAME TO "Salary";
CREATE INDEX "Salary_employeeId_effectiveTo_idx" ON "Salary"("employeeId", "effectiveTo");
CREATE UNIQUE INDEX "Salary_employeeId_effectiveFrom_key" ON "Salary"("employeeId", "effectiveFrom");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Employee_deletedAt_idx" ON "Employee"("deletedAt");

-- IDs are opaque strings supplied by the corresponding service. Keep prefixes
-- enforced in SQLite because Prisma has no native prefixed-ID default.
DROP TRIGGER IF EXISTS "Employee_id_prefix_insert";
DROP TRIGGER IF EXISTS "Employee_id_prefix_update";
CREATE TRIGGER "Department_id_prefix_insert" BEFORE INSERT ON "Department"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'dep_?*'
BEGIN SELECT RAISE(ABORT, 'Department id must use the dep_ prefix'); END;
CREATE TRIGGER "Department_id_prefix_update" BEFORE UPDATE OF "id" ON "Department"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'dep_?*'
BEGIN SELECT RAISE(ABORT, 'Department id must use the dep_ prefix'); END;

CREATE TRIGGER "Employee_id_prefix_insert" BEFORE INSERT ON "Employee"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'emp_?*'
BEGIN SELECT RAISE(ABORT, 'Employee id must use the emp_ prefix'); END;
CREATE TRIGGER "Employee_id_prefix_update" BEFORE UPDATE OF "id" ON "Employee"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'emp_?*'
BEGIN SELECT RAISE(ABORT, 'Employee id must use the emp_ prefix'); END;

CREATE TRIGGER "OnboardingTask_id_prefix_insert" BEFORE INSERT ON "OnboardingTask"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'task_?*'
BEGIN SELECT RAISE(ABORT, 'Onboarding task id must use the task_ prefix'); END;
CREATE TRIGGER "OnboardingTask_id_prefix_update" BEFORE UPDATE OF "id" ON "OnboardingTask"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'task_?*'
BEGIN SELECT RAISE(ABORT, 'Onboarding task id must use the task_ prefix'); END;

CREATE TRIGGER "Salary_id_prefix_insert" BEFORE INSERT ON "Salary"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'sal_?*'
BEGIN SELECT RAISE(ABORT, 'Salary id must use the sal_ prefix'); END;
CREATE TRIGGER "Salary_id_prefix_update" BEFORE UPDATE OF "id" ON "Salary"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'sal_?*'
BEGIN SELECT RAISE(ABORT, 'Salary id must use the sal_ prefix'); END;

CREATE TRIGGER "Document_id_prefix_insert" BEFORE INSERT ON "Document"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'doc_?*'
BEGIN SELECT RAISE(ABORT, 'Document id must use the doc_ prefix'); END;
CREATE TRIGGER "Document_id_prefix_update" BEFORE UPDATE OF "id" ON "Document"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'doc_?*'
BEGIN SELECT RAISE(ABORT, 'Document id must use the doc_ prefix'); END;

CREATE TRIGGER "Expense_id_prefix_insert" BEFORE INSERT ON "Expense"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'exp_?*'
BEGIN SELECT RAISE(ABORT, 'Expense id must use the exp_ prefix'); END;
CREATE TRIGGER "Expense_id_prefix_update" BEFORE UPDATE OF "id" ON "Expense"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'exp_?*'
BEGIN SELECT RAISE(ABORT, 'Expense id must use the exp_ prefix'); END;

CREATE TRIGGER "Resignation_id_prefix_insert" BEFORE INSERT ON "Resignation"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'res_?*'
BEGIN SELECT RAISE(ABORT, 'Resignation id must use the res_ prefix'); END;
CREATE TRIGGER "Resignation_id_prefix_update" BEFORE UPDATE OF "id" ON "Resignation"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'res_?*'
BEGIN SELECT RAISE(ABORT, 'Resignation id must use the res_ prefix'); END;

CREATE TRIGGER "ExitClearance_id_prefix_insert" BEFORE INSERT ON "ExitClearance"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'clr_?*'
BEGIN SELECT RAISE(ABORT, 'Exit clearance id must use the clr_ prefix'); END;
CREATE TRIGGER "ExitClearance_id_prefix_update" BEFORE UPDATE OF "id" ON "ExitClearance"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'clr_?*'
BEGIN SELECT RAISE(ABORT, 'Exit clearance id must use the clr_ prefix'); END;

CREATE TRIGGER "AuditLog_id_prefix_insert" BEFORE INSERT ON "AuditLog"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'aud_?*'
BEGIN SELECT RAISE(ABORT, 'Audit log id must use the aud_ prefix'); END;
CREATE TRIGGER "AuditLog_id_prefix_update" BEFORE UPDATE OF "id" ON "AuditLog"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'aud_?*'
BEGIN SELECT RAISE(ABORT, 'Audit log id must use the aud_ prefix'); END;

-- Employee codes are sequential and remain reserved because employees are
-- soft-deleted. The max code therefore continues advancing after deletion.
CREATE TRIGGER "Employee_code_sequence_insert" BEFORE INSERT ON "Employee"
FOR EACH ROW
WHEN NEW."employeeCode" != 'EMP-' || printf('%04d',
    (SELECT COALESCE(MAX(CAST(SUBSTR("employeeCode", 5) AS INTEGER)), 0) + 1 FROM "Employee"))
BEGIN SELECT RAISE(ABORT, 'Employee code must be the next EMP-#### value'); END;
CREATE TRIGGER "Employee_code_immutable_update" BEFORE UPDATE OF "employeeCode" ON "Employee"
FOR EACH ROW WHEN NEW."employeeCode" != OLD."employeeCode"
BEGIN SELECT RAISE(ABORT, 'Employee code cannot be changed'); END;
CREATE TRIGGER "Employee_soft_delete_only" BEFORE DELETE ON "Employee"
FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'Employees are soft-deleted; set deletedAt to preserve codes and history'); END;

-- Salary ranges are inclusive YYYY-MM-DD intervals. Reject malformed or
-- reversed ranges, plus overlaps on both insert and update.
CREATE TRIGGER "Salary_period_insert" BEFORE INSERT ON "Salary"
FOR EACH ROW
WHEN NEW."effectiveFrom" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  OR (NEW."effectiveTo" IS NOT NULL AND NEW."effectiveTo" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
  OR (NEW."effectiveTo" IS NOT NULL AND NEW."effectiveTo" < NEW."effectiveFrom")
  OR EXISTS (
      SELECT 1 FROM "Salary" AS existing
      WHERE existing."employeeId" = NEW."employeeId"
        AND (existing."effectiveTo" IS NULL OR existing."effectiveTo" >= NEW."effectiveFrom")
        AND (NEW."effectiveTo" IS NULL OR existing."effectiveFrom" <= NEW."effectiveTo")
  )
BEGIN SELECT RAISE(ABORT, 'Salary dates must be valid, ordered, and non-overlapping'); END;

CREATE TRIGGER "Salary_period_update" BEFORE UPDATE OF "employeeId", "effectiveFrom", "effectiveTo" ON "Salary"
FOR EACH ROW
WHEN NEW."effectiveFrom" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
  OR (NEW."effectiveTo" IS NOT NULL AND NEW."effectiveTo" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
  OR (NEW."effectiveTo" IS NOT NULL AND NEW."effectiveTo" < NEW."effectiveFrom")
  OR EXISTS (
      SELECT 1 FROM "Salary" AS existing
      WHERE existing."employeeId" = NEW."employeeId"
        AND existing."id" != NEW."id"
        AND (existing."effectiveTo" IS NULL OR existing."effectiveTo" >= NEW."effectiveFrom")
        AND (NEW."effectiveTo" IS NULL OR existing."effectiveFrom" <= NEW."effectiveTo")
  )
BEGIN SELECT RAISE(ABORT, 'Salary dates must be valid, ordered, and non-overlapping'); END;

CREATE TRIGGER "Salary_history_immutable" BEFORE DELETE ON "Salary"
FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'Salary history rows cannot be deleted'); END;

-- Prisma enums are checked by Prisma Client; triggers keep SQLite values valid
-- for direct SQL and other database clients too.
CREATE TRIGGER "Employee_values_insert" BEFORE INSERT ON "Employee"
FOR EACH ROW WHEN NEW."employmentType" NOT IN ('FULL_TIME', 'INTERN')
    OR NEW."status" NOT IN ('ONBOARDING', 'ACTIVE', 'RESIGNED')
    OR NEW."joiningDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
BEGIN SELECT RAISE(ABORT, 'Invalid employee type or status'); END;
CREATE TRIGGER "Employee_values_update" BEFORE UPDATE OF "employmentType", "status", "joiningDate" ON "Employee"
FOR EACH ROW WHEN NEW."employmentType" NOT IN ('FULL_TIME', 'INTERN')
    OR NEW."status" NOT IN ('ONBOARDING', 'ACTIVE', 'RESIGNED')
    OR NEW."joiningDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
BEGIN SELECT RAISE(ABORT, 'Invalid employee type or status'); END;

CREATE TRIGGER "OnboardingTask_values_insert" BEFORE INSERT ON "OnboardingTask"
FOR EACH ROW WHEN NEW."code" NOT IN ('ID_VERIFICATION', 'OFFER_LETTER_SIGNED', 'BANK_DETAILS', 'TAX_FORMS', 'ASSET_ALLOCATION', 'INDUCTION')
    OR NEW."status" NOT IN ('PENDING', 'COMPLETED')
BEGIN SELECT RAISE(ABORT, 'Invalid onboarding task code or status'); END;
CREATE TRIGGER "OnboardingTask_values_update" BEFORE UPDATE OF "code", "status" ON "OnboardingTask"
FOR EACH ROW WHEN NEW."code" NOT IN ('ID_VERIFICATION', 'OFFER_LETTER_SIGNED', 'BANK_DETAILS', 'TAX_FORMS', 'ASSET_ALLOCATION', 'INDUCTION')
    OR NEW."status" NOT IN ('PENDING', 'COMPLETED')
BEGIN SELECT RAISE(ABORT, 'Invalid onboarding task code or status'); END;

CREATE TRIGGER "Salary_values_insert" BEFORE INSERT ON "Salary"
FOR EACH ROW WHEN NEW."currency" != 'INR'
    OR NEW."base" < 0 OR NEW."hra" < 0 OR NEW."specialAllowance" < 0
    OR NEW."pfDeduction" < 0 OR NEW."taxDeduction" < 0
    OR NEW."grossSalary" < 0 OR NEW."netSalary" < 0 OR NEW."annualCtc" < 0
BEGIN SELECT RAISE(ABORT, 'Salary currency must be INR and amounts cannot be negative'); END;
CREATE TRIGGER "Salary_values_update" BEFORE UPDATE OF "currency", "base", "hra", "specialAllowance", "pfDeduction", "taxDeduction", "grossSalary", "netSalary", "annualCtc" ON "Salary"
FOR EACH ROW WHEN NEW."currency" != 'INR'
    OR NEW."base" < 0 OR NEW."hra" < 0 OR NEW."specialAllowance" < 0
    OR NEW."pfDeduction" < 0 OR NEW."taxDeduction" < 0
    OR NEW."grossSalary" < 0 OR NEW."netSalary" < 0 OR NEW."annualCtc" < 0
BEGIN SELECT RAISE(ABORT, 'Salary currency must be INR and amounts cannot be negative'); END;

CREATE TRIGGER "Document_values_insert" BEFORE INSERT ON "Document"
FOR EACH ROW WHEN NEW."status" NOT IN ('PENDING', 'VERIFIED', 'REJECTED') OR NEW."fileSize" < 0
BEGIN SELECT RAISE(ABORT, 'Invalid document status or file size'); END;
CREATE TRIGGER "Document_values_update" BEFORE UPDATE OF "status", "fileSize" ON "Document"
FOR EACH ROW WHEN NEW."status" NOT IN ('PENDING', 'VERIFIED', 'REJECTED') OR NEW."fileSize" < 0
BEGIN SELECT RAISE(ABORT, 'Invalid document status or file size'); END;

CREATE TRIGGER "Expense_values_insert" BEFORE INSERT ON "Expense"
FOR EACH ROW WHEN NEW."category" NOT IN ('TRAVEL', 'MEALS', 'EQUIPMENT', 'SOFTWARE', 'OTHER')
    OR NEW."status" NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PAID')
    OR NEW."amount" < 0
    OR NEW."expenseDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
BEGIN SELECT RAISE(ABORT, 'Invalid expense category, status, amount, or date'); END;
CREATE TRIGGER "Expense_values_update" BEFORE UPDATE OF "category", "status", "amount", "expenseDate" ON "Expense"
FOR EACH ROW WHEN NEW."category" NOT IN ('TRAVEL', 'MEALS', 'EQUIPMENT', 'SOFTWARE', 'OTHER')
    OR NEW."status" NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PAID')
    OR NEW."amount" < 0
    OR NEW."expenseDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
BEGIN SELECT RAISE(ABORT, 'Invalid expense category, status, amount, or date'); END;

CREATE TRIGGER "Resignation_values_insert" BEFORE INSERT ON "Resignation"
FOR EACH ROW WHEN NEW."status" NOT IN ('CLEARANCE_PENDING', 'WITHDRAWN', 'EXITED')
    OR NEW."resignationDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    OR NEW."lastWorkingDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    OR NEW."lastWorkingDate" < NEW."resignationDate"
BEGIN SELECT RAISE(ABORT, 'Invalid resignation status or dates'); END;
CREATE TRIGGER "Resignation_values_update" BEFORE UPDATE OF "status", "resignationDate", "lastWorkingDate" ON "Resignation"
FOR EACH ROW WHEN NEW."status" NOT IN ('CLEARANCE_PENDING', 'WITHDRAWN', 'EXITED')
    OR NEW."resignationDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    OR NEW."lastWorkingDate" NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    OR NEW."lastWorkingDate" < NEW."resignationDate"
BEGIN SELECT RAISE(ABORT, 'Invalid resignation status or dates'); END;

CREATE TRIGGER "ExitClearance_values_insert" BEFORE INSERT ON "ExitClearance"
FOR EACH ROW WHEN NEW."code" NOT IN ('ASSET_RETURN', 'KNOWLEDGE_TRANSFER', 'EXIT_INTERVIEW', 'FINAL_SETTLEMENT')
    OR NEW."status" NOT IN ('PENDING', 'COMPLETED')
BEGIN SELECT RAISE(ABORT, 'Invalid exit clearance code or status'); END;
CREATE TRIGGER "ExitClearance_values_update" BEFORE UPDATE OF "code", "status" ON "ExitClearance"
FOR EACH ROW WHEN NEW."code" NOT IN ('ASSET_RETURN', 'KNOWLEDGE_TRANSFER', 'EXIT_INTERVIEW', 'FINAL_SETTLEMENT')
    OR NEW."status" NOT IN ('PENDING', 'COMPLETED')
BEGIN SELECT RAISE(ABORT, 'Invalid exit clearance code or status'); END;
