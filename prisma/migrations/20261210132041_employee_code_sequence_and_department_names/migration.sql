-- CreateTable
CREATE TABLE "_EmployeeCodeSequence" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "lastNumber" INTEGER NOT NULL DEFAULT 0
);

-- Seed the counter from retained employee codes so future allocations continue
-- after soft deletion and remain compatible with the database sequence guard.
INSERT INTO "_EmployeeCodeSequence" ("id", "lastNumber")
SELECT 1, COALESCE(MAX(CAST(SUBSTR("employeeCode", 5) AS INTEGER)), 0)
FROM "Employee";

-- Department names are treated case-insensitively for duplicate detection.
DROP INDEX "Department_name_key";
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name" COLLATE NOCASE);
