-- Audit events without an authenticated actor must remain honest: actorId is
-- nullable because the current API has no authentication context.
CREATE TABLE "new_AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "detailsJson" TEXT
);

INSERT INTO "new_AuditLog" ("action", "actorId", "detailsJson", "entityId", "entityType", "id", "timestamp")
SELECT "action", "actorId", "detailsJson", "entityId", "entityType", "id", "timestamp" FROM "AuditLog";

DROP TABLE "AuditLog";
ALTER TABLE "new_AuditLog" RENAME TO "AuditLog";
CREATE INDEX "AuditLog_entityType_entityId_timestamp_idx" ON "AuditLog"("entityType", "entityId", "timestamp");
CREATE INDEX "AuditLog_actorId_timestamp_idx" ON "AuditLog"("actorId", "timestamp");

CREATE TRIGGER "AuditLog_id_prefix_insert" BEFORE INSERT ON "AuditLog"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'aud_?*'
BEGIN SELECT RAISE(ABORT, 'Audit log id must use the aud_ prefix'); END;
CREATE TRIGGER "AuditLog_id_prefix_update" BEFORE UPDATE OF "id" ON "AuditLog"
FOR EACH ROW WHEN NEW."id" NOT GLOB 'aud_?*'
BEGIN SELECT RAISE(ABORT, 'Audit log id must use the aud_ prefix'); END;
