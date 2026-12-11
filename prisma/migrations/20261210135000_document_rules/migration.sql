-- Keep document types and verification transitions valid for direct SQL writes too.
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
