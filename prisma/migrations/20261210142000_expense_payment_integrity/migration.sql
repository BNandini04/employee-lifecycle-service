-- A paid expense can only be created by transitioning an approved, unpaid row.
CREATE TRIGGER "Expense_paid_transition"
BEFORE UPDATE OF "status", "paidAt" ON "Expense"
FOR EACH ROW
WHEN (NEW."status" = 'PAID' AND (OLD."status" != 'APPROVED' OR OLD."paidAt" IS NOT NULL OR NEW."paidAt" IS NULL))
  OR (OLD."status" = 'PAID' AND NEW."status" != 'PAID')
BEGIN SELECT RAISE(ABORT, 'Invalid or reversed expense payment'); END;

CREATE TRIGGER "Expense_paid_at_immutable"
BEFORE UPDATE OF "paidAt" ON "Expense"
FOR EACH ROW
WHEN (OLD."paidAt" IS NOT NULL AND NEW."paidAt" IS NOT OLD."paidAt")
  OR (NEW."paidAt" IS NOT NULL AND NEW."status" != 'PAID')
BEGIN SELECT RAISE(ABORT, 'Expense payment timestamp is immutable'); END;

CREATE TRIGGER "Expense_no_paid_insert"
BEFORE INSERT ON "Expense"
FOR EACH ROW WHEN NEW."status" = 'PAID' OR NEW."paidAt" IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'Expenses must be paid through the payment transition'); END;
