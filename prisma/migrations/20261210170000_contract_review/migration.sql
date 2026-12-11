-- verified_by is an identifier supplied by an unauthenticated API caller.
-- It must be non-empty, but it is not necessarily an employee ID.
-- Rebuild Document to remove the old Employee foreign key without changing
-- its employee ownership foreign key or its financial/exit document links.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

DROP INDEX IF EXISTS "Resignation_resignationLetterId_key";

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
    CONSTRAINT "Document_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO "new_Document" ("id", "employeeId", "type", "fileName", "storagePath", "mimeType", "fileSize", "status", "verifiedById", "verifiedAt", "createdAt", "updatedAt")
SELECT "id", "employeeId", "type", "fileName", "storagePath", "mimeType", "fileSize", "status", "verifiedById", "verifiedAt", "createdAt", "updatedAt" FROM "Document";

DROP TABLE "Document";
ALTER TABLE "new_Document" RENAME TO "Document";
CREATE INDEX "Document_employeeId_status_idx" ON "Document"("employeeId", "status");
CREATE INDEX "Document_verifiedById_idx" ON "Document"("verifiedById");

CREATE TRIGGER "Document_id_prefix_insert" BEFORE INSERT ON "Document"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'doc_?*'
BEGIN SELECT RAISE(ABORT, 'Document id must use the doc_ prefix'); END;
CREATE TRIGGER "Document_id_prefix_update" BEFORE UPDATE OF "id" ON "Document"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'doc_?*'
BEGIN SELECT RAISE(ABORT, 'Document id must use the doc_ prefix'); END;

CREATE TRIGGER "Document_values_insert" BEFORE INSERT ON "Document"
FOR EACH ROW WHEN NEW."status" NOT IN ('PENDING', 'VERIFIED', 'REJECTED') OR NEW."fileSize" < 0
BEGIN SELECT RAISE(ABORT, 'Invalid document status or file size'); END;
CREATE TRIGGER "Document_values_update" BEFORE UPDATE OF "status", "fileSize" ON "Document"
FOR EACH ROW WHEN NEW."status" NOT IN ('PENDING', 'VERIFIED', 'REJECTED') OR NEW."fileSize" < 0
BEGIN SELECT RAISE(ABORT, 'Invalid document status or file size'); END;

CREATE TRIGGER "Document_type_insert" BEFORE INSERT ON "Document"
FOR EACH ROW WHEN NEW."type" NOT IN ('ID_PROOF', 'OFFER_LETTER', 'RESIGNATION_LETTER', 'EXPENSE_RECEIPT', 'OTHER')
BEGIN SELECT RAISE(ABORT, 'Invalid document type'); END;
CREATE TRIGGER "Document_type_update" BEFORE UPDATE OF "type" ON "Document"
FOR EACH ROW WHEN NEW."type" NOT IN ('ID_PROOF', 'OFFER_LETTER', 'RESIGNATION_LETTER', 'EXPENSE_RECEIPT', 'OTHER')
BEGIN SELECT RAISE(ABORT, 'Invalid document type'); END;
CREATE TRIGGER "Document_verification_transition" BEFORE UPDATE OF "status" ON "Document"
FOR EACH ROW WHEN NEW."status" != OLD."status"
  AND NOT (OLD."status" = 'PENDING' AND NEW."status" IN ('VERIFIED', 'REJECTED'))
BEGIN SELECT RAISE(ABORT, 'Invalid document status transition'); END;

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
