import { EmployeeStatus, Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { writeAuditLog } from "../audit/audit.service";

const requiredTaskCodes = [
  "ID_VERIFICATION",
  "OFFER_LETTER_SIGNED",
  "BANK_DETAILS",
  "TAX_FORMS",
  "ASSET_ALLOCATION",
  "INDUCTION",
] as const;

const requiredDocumentTypes = ["ID_PROOF", "OFFER_LETTER"] as const;
type DatabaseClient = Prisma.TransactionClient | PrismaClient;

async function activateIfReady(employeeId: string, db: DatabaseClient): Promise<boolean> {
  const employee = await db.employee.findFirst({
    where: { id: employeeId, deletedAt: null, status: EmployeeStatus.ONBOARDING },
    select: { id: true },
  });
  if (!employee) {
    return false;
  }

  const tasks = await db.onboardingTask.findMany({
    where: { employeeId, status: "COMPLETED" },
    select: { code: true },
  });
  const completedCodes = new Set(tasks.map((task) => task.code));
  if (!requiredTaskCodes.every((code) => completedCodes.has(code))) {
    return false;
  }

  const verifiedDocuments = await db.document.findMany({
    where: { employeeId, status: "VERIFIED", type: { in: [...requiredDocumentTypes] } },
    select: { type: true },
  });
  const verifiedTypes = new Set(verifiedDocuments.map((document) => document.type));
  if (!requiredDocumentTypes.every((type) => verifiedTypes.has(type))) {
    return false;
  }

  const result = await db.employee.updateMany({
    where: { id: employeeId, deletedAt: null, status: EmployeeStatus.ONBOARDING },
    data: { status: EmployeeStatus.ACTIVE },
  });

  if (result.count === 1) {
    await writeAuditLog(db, {
      entityType: "EMPLOYEE",
      entityId: employeeId,
      action: "EMPLOYEE_ACTIVATED",
      details: { status: EmployeeStatus.ACTIVE },
    });
    return true;
  }
  return false;
}

/**
 * Reusable from task updates and later document verification. It only promotes
 * ONBOARDING employees, so activation never moves an employee backwards.
 */
export async function activateEmployeeIfReady(
  employeeId: string,
  transaction?: Prisma.TransactionClient,
): Promise<boolean> {
  if (transaction) {
    return activateIfReady(employeeId, transaction);
  }
  return prisma.$transaction((tx) => activateIfReady(employeeId, tx));
}
