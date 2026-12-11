import { DocumentStatus, Prisma, type Document, type PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "../../config/prisma";
import { activateEmployeeIfReady } from "../onboarding/activation.service";
import { AppError } from "../../utils/AppError";
import { writeAuditLog } from "../audit/audit.service";
import type { ListDocumentsInput, VerifyDocumentInput } from "./document.schemas";

type DbClient = Prisma.TransactionClient | PrismaClient;

function toApiDocument(document: Document) {
  return {
    id: document.id,
    employee_id: document.employeeId,
    doc_type: document.type,
    file_name: document.fileName,
    mime_type: document.mimeType,
    file_size: document.fileSize,
    status: document.status,
    verified_by: document.verifiedById,
    verified_at: document.verifiedAt?.toISOString() ?? null,
    uploaded_at: document.createdAt.toISOString(),
  };
}

export async function assertEmployeeAvailable(employeeId: string, db: DbClient = prisma): Promise<void> {
  const employee = await db.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true },
  });
  if (!employee) throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
}

export async function createDocument(input: {
  employeeId: string;
  type: Document["type"];
  fileName: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
}) {
  return prisma.$transaction(async (tx) => {
    await assertEmployeeAvailable(input.employeeId, tx);
    const document = await tx.document.create({
      data: {
        id: `doc_${randomUUID()}`,
        employeeId: input.employeeId,
        type: input.type,
        fileName: input.fileName,
        storagePath: input.storagePath,
        mimeType: input.mimeType,
        fileSize: input.fileSize,
        status: DocumentStatus.PENDING,
      },
    });
    await writeAuditLog(tx, {
      entityType: "DOCUMENT",
      entityId: document.id,
      action: "DOCUMENT_UPLOADED",
      details: { employee_id: document.employeeId, doc_type: document.type, mime_type: document.mimeType, file_size: document.fileSize },
    });
    return toApiDocument(document);
  });
}

export async function listEmployeeDocuments(employeeId: string, input: ListDocumentsInput) {
  await assertEmployeeAvailable(employeeId);
  const where: Prisma.DocumentWhereInput = {
    employeeId,
    ...(input.status ? { status: input.status } : {}),
    ...(input.doc_type ? { type: input.doc_type } : {}),
  };
  const [documents, total] = await Promise.all([
    prisma.document.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (input.page - 1) * input.page_size,
      take: input.page_size,
    }),
    prisma.document.count({ where }),
  ]);
  return { data: documents.map(toApiDocument), total };
}

export async function verifyDocument(id: string, input: VerifyDocumentInput) {
  try {
    return await prisma.$transaction(async (tx) => {
      const document = await tx.document.findUnique({ where: { id } });
      if (!document) throw new AppError(404, "RESOURCE_NOT_FOUND", "Document was not found");
      if (document.status !== DocumentStatus.PENDING || input.status === DocumentStatus.PENDING) {
        throw new AppError(409, "INVALID_STATUS_TRANSITION", "Only PENDING documents can be verified or rejected");
      }

      const result = await tx.document.updateMany({
        where: { id, status: DocumentStatus.PENDING },
        data: {
          status: input.status,
          verifiedById: input.verified_by,
          verifiedAt: new Date(),
        },
      });
      if (result.count === 0) {
        throw new AppError(409, "INVALID_STATUS_TRANSITION", "Only PENDING documents can be verified or rejected");
      }

      await writeAuditLog(tx, {
        entityType: "DOCUMENT",
        entityId: id,
        action: input.status === DocumentStatus.VERIFIED ? "DOCUMENT_VERIFIED" : "DOCUMENT_REJECTED",
        actorId: input.verified_by,
        details: { employee_id: document.employeeId, doc_type: document.type, status: input.status },
      });

      await activateEmployeeIfReady(document.employeeId, tx);
      const updated = await tx.document.findUniqueOrThrow({ where: { id } });
      return toApiDocument(updated);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P1008", "P2028", "P2034"].includes(error.code)) {
      const latest = await prisma.document.findUnique({ where: { id }, select: { status: true } });
      if (!latest) throw new AppError(404, "RESOURCE_NOT_FOUND", "Document was not found");
      if (latest.status !== DocumentStatus.PENDING) {
        throw new AppError(409, "INVALID_STATUS_TRANSITION", "Only PENDING documents can be verified or rejected");
      }
    }
    throw error;
  }
}

export async function getDocument(id: string) {
  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) throw new AppError(404, "RESOURCE_NOT_FOUND", "Document was not found");
  return document;
}

export { toApiDocument };
