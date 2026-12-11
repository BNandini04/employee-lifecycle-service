ALTER TABLE "Resignation" ADD COLUMN "exitedAt" DATETIME;

-- Withdrawn rows remain as history, while only one pending resignation may
-- exist for a given employee at a time.
CREATE UNIQUE INDEX "Resignation_one_active_per_employee"
ON "Resignation"("employeeId") WHERE "status" = 'CLEARANCE_PENDING';

CREATE TRIGGER "Resignation_active_employee_insert"
BEFORE INSERT ON "Resignation"
FOR EACH ROW
WHEN NEW."status" = 'CLEARANCE_PENDING'
  AND (SELECT "status" FROM "Employee" WHERE "id" = NEW."employeeId") != 'ACTIVE'
BEGIN SELECT RAISE(ABORT, 'Only active employees may have a pending resignation'); END;

CREATE TRIGGER "Resignation_status_transition"
BEFORE UPDATE OF "status" ON "Resignation"
FOR EACH ROW
WHEN NEW."status" != OLD."status"
  AND NOT (OLD."status" = 'CLEARANCE_PENDING' AND NEW."status" IN ('WITHDRAWN', 'EXITED'))
BEGIN SELECT RAISE(ABORT, 'Invalid resignation status transition'); END;

CREATE TRIGGER "Resignation_exit_timestamp"
BEFORE UPDATE OF "status", "exitedAt" ON "Resignation"
FOR EACH ROW
WHEN (NEW."status" = 'EXITED' AND NEW."exitedAt" IS NULL)
  OR (NEW."status" != 'EXITED' AND NEW."exitedAt" IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'Exit timestamp must match EXITED status'); END;

CREATE TRIGGER "Resignation_exit_timestamp_immutable"
BEFORE UPDATE OF "exitedAt" ON "Resignation"
FOR EACH ROW
WHEN OLD."exitedAt" IS NOT NULL AND NEW."exitedAt" IS NOT OLD."exitedAt"
BEGIN SELECT RAISE(ABORT, 'Exit timestamp is immutable'); END;

CREATE TRIGGER "Resignation_exit_ready"
BEFORE UPDATE OF "status" ON "Resignation"
FOR EACH ROW
WHEN NEW."status" = 'EXITED'
  AND (
    OLD."status" != 'CLEARANCE_PENDING'
    OR (SELECT "status" FROM "Employee" WHERE "id" = NEW."employeeId") != 'ACTIVE'
    OR NEW."exitedAt" IS NULL
    OR (SELECT COUNT(*) FROM "ExitClearance" WHERE "resignationId" = NEW."id" AND "status" = 'COMPLETED') != 4
  )
BEGIN SELECT RAISE(ABORT, 'Resignation is not ready for exit'); END;

CREATE TRIGGER "ExitClearance_parent_pending"
BEFORE UPDATE OF "status" ON "ExitClearance"
FOR EACH ROW
WHEN NEW."status" != OLD."status"
  AND (SELECT "status" FROM "Resignation" WHERE "id" = NEW."resignationId") != 'CLEARANCE_PENDING'
BEGIN SELECT RAISE(ABORT, 'Clearance can only change while resignation is pending'); END;
