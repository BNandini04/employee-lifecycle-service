import { DocumentStatus, DocumentType } from "@prisma/client";
import { z } from "zod";

export const documentTypeSchema = z.nativeEnum(DocumentType);

export const listDocumentsSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().positive().max(100).default(20),
  status: z.nativeEnum(DocumentStatus).optional(),
  doc_type: documentTypeSchema.optional(),
});

export const verifyDocumentSchema = z.object({
  status: z.enum([DocumentStatus.PENDING, DocumentStatus.VERIFIED, DocumentStatus.REJECTED]),
  verified_by: z.string().trim().min(1),
}).strict();

export type ListDocumentsInput = z.infer<typeof listDocumentsSchema>;
export type VerifyDocumentInput = z.infer<typeof verifyDocumentSchema>;
