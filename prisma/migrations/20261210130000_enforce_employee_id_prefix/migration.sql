-- Prisma cannot express a prefixed string default for SQLite IDs. Require the
-- employee service to provide an emp_ ID and reject malformed IDs in SQLite.
CREATE TRIGGER "Employee_id_prefix_insert"
BEFORE INSERT ON "Employee"
FOR EACH ROW
WHEN NEW."id" NOT GLOB 'emp_?*'
BEGIN
    SELECT RAISE(ABORT, 'Employee id must start with emp_ and include a value');
END;

CREATE TRIGGER "Employee_id_prefix_update"
BEFORE UPDATE OF "id" ON "Employee"
FOR EACH ROW
WHEN NEW."id" NOT GLOB 'emp_?*'
BEGIN
    SELECT RAISE(ABORT, 'Employee id must start with emp_ and include a value');
END;
