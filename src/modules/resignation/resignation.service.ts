import {
  EmployeeStatus,
  ExitClearanceCode,
  ExitClearanceStatus,
  Prisma,
  ResignationStatus,
  type Resignation,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/AppError";
import { createId } from "../../utils/ids";
import { writeAuditLog } from "../audit/audit.service";
import type { CreateResignationInput, UpdateClearanceInput } from "./resignation.schemas";

const clearanceOrder: ExitClearanceCode[] = [
  ExitClearanceCode.ASSET_RETURN,
  ExitClearanceCode.KNOWLEDGE_TRANSFER,
  ExitClearanceCode.EXIT_INTERVIEW,
  ExitClearanceCode.FINAL_SETTLEMENT,
];

function toApiResignation(resignation: Resignation & { exitClearances: Array<{
  id: string;
  code: ExitClearanceCode;
  status: ExitClearanceStatus;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}> }) {
  const byCode = new Map(resignation.exitClearances.map((clearance) => [clearance.code, clearance]));
  return {
    id: resignation.id,
    employee_id: resignation.employeeId,
    resignation_date: resignation.resignationDate,
    last_working_date: resignation.lastWorkingDate,
    status: resignation.status,
    resignation_letter_id: resignation.resignationLetterId,
    exited_at: resignation.exitedAt?.toISOString() ?? null,
    clearance: clearanceOrder.flatMap((code) => {
      const task = byCode.get(code);
      return task ? [{
        id: task.id,
        code: task.code,
        status: task.status,
        completed_at: task.completedAt?.toISOString() ?? null,
        created_at: task.createdAt.toISOString(),
        updated_at: task.updatedAt.toISOString(),
      }] : [];
    }),
    created_at: resignation.createdAt.toISOString(),
    updated_at: resignation.updatedAt.toISOString(),
  };
}

function notFound(kind: string): AppError {
  return new AppError(404, "RESOURCE_NOT_FOUND", `${kind} was not found`);
}

function invalidTransition(): AppError {
  return new AppError(409, "INVALID_STATUS_TRANSITION", "Resignation status does not allow this action");
}

function retryableDatabaseConflict(error: unknown): boolean {
  const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
  const message = error instanceof Error ? error.message : "";
  return ["P1008", "P2028", "P2034"].includes(code) || /database is locked|busy snapshot|SQLITE_BUSY/i.test(message);
}

function noticeDays(resignationDate: string, lastWorkingDate: string): number {
  const start = new Date(`${resignationDate}T00:00:00.000Z`).getTime();
  const end = new Date(`${lastWorkingDate}T00:00:00.000Z`).getTime();
  return (end - start) / 86_400_000;
}

function validateNotice(input: CreateResignationInput, employmentType: "FULL_TIME" | "INTERN") {
  if (input.last_working_date < input.resignation_date) {
    throw new AppError(422, "NOTICE_PERIOD_SHORT", "last_working_date must be on or after resignation_date");
  }
  const requiredNotice = employmentType === "INTERN" ? 15 : 30;
  if (noticeDays(input.resignation_date, input.last_working_date) < requiredNotice) {
    throw new AppError(422, "NOTICE_PERIOD_SHORT", `Notice period must be at least ${requiredNotice} calendar days`);
  }
}

async function getResignationWithClearance(db: Prisma.TransactionClient | typeof prisma, id: string) {
  return db.resignation.findUnique({
    where: { id },
    include: { exitClearances: true },
  });
}

export async function createResignation(employeeId: string, input: CreateResignationInput) {
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await prisma.$transaction(async (tx) => {
          const employee = await tx.employee.findFirst({
            where: { id: employeeId, deletedAt: null },
            select: { id: true, status: true, employmentType: true },
          });
          if (!employee) throw notFound("Employee");
          if (employee.status !== EmployeeStatus.ACTIVE) {
            throw new AppError(409, "EMPLOYEE_NOT_ACTIVE", "Only ACTIVE employees may resign");
          }
          validateNotice(input, employee.employmentType);

          const active = await tx.resignation.findFirst({
            where: { employeeId, status: ResignationStatus.CLEARANCE_PENDING },
            select: { id: true },
          });
          if (active) throw new AppError(409, "RESIGNATION_EXISTS", "An active resignation already exists for this employee");

          const letter = await tx.document.findFirst({
            where: {
              employeeId,
              type: "RESIGNATION_LETTER",
              status: "VERIFIED",
            },
            orderBy: { createdAt: "desc" },
            select: { id: true },
          });
          if (!letter) {
            throw new AppError(422, "RESIGNATION_LETTER_REQUIRED", "A verified resignation letter is required");
          }

          const resignation = await tx.resignation.create({
            data: {
              id: createId("res_"),
              employeeId,
              resignationDate: input.resignation_date,
              lastWorkingDate: input.last_working_date,
              status: ResignationStatus.CLEARANCE_PENDING,
              resignationLetterId: letter.id,
              exitClearances: {
                create: clearanceOrder.map((code) => ({
                  id: createId("clr_"),
                  code,
                  status: ExitClearanceStatus.PENDING,
                })),
              },
            },
            include: { exitClearances: true },
          });
          await writeAuditLog(tx, {
            entityType: "RESIGNATION",
            entityId: resignation.id,
            action: "RESIGNATION_CREATED",
            details: { employee_id: employeeId, clearance_count: clearanceOrder.length },
          });
          return toApiResignation(resignation);
        }, { maxWait: 10000, timeout: 15000 });
      } catch (error) {
        if (error instanceof AppError) throw error;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new AppError(409, "RESIGNATION_EXISTS", "An active resignation already exists for this employee");
        }
        if (retryableDatabaseConflict(error)) {
          const latestEmployee = await prisma.employee.findFirst({
            where: { id: employeeId, deletedAt: null },
            select: { id: true },
          });
          if (!latestEmployee) throw notFound("Employee");
          const active = await prisma.resignation.findFirst({
            where: { employeeId, status: ResignationStatus.CLEARANCE_PENDING },
            select: { id: true },
          });
          if (active) throw new AppError(409, "RESIGNATION_EXISTS", "An active resignation already exists for this employee");
          if (attempt < 3) continue;
          throw new AppError(503, "DATABASE_BUSY", "Could not serialize resignation creation; retry the request");
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
          throw new AppError(422, "RESIGNATION_LETTER_REQUIRED", "A verified resignation letter is required");
        }
        throw error;
      }
    }
  } catch (error) {
    throw error;
  }
  throw new AppError(503, "DATABASE_BUSY", "Could not serialize resignation creation; retry the request");
}

export async function getEmployeeResignation(employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true },
  });
  if (!employee) throw notFound("Employee");

  // Prefer the current pending resignation; after completion or withdrawal,
  // fall back to the newest historical resignation for this employee.
  const active = await prisma.resignation.findFirst({
    where: { employeeId, status: ResignationStatus.CLEARANCE_PENDING },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { exitClearances: true },
  });
  const resignation = active ?? await prisma.resignation.findFirst({
    where: { employeeId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { exitClearances: true },
  });
  if (!resignation) throw notFound("Resignation");
  return toApiResignation(resignation);
}

export async function updateClearance(id: string, code: ExitClearanceCode, input: UpdateClearanceInput) {
  return prisma.$transaction(async (tx) => {
    const resignation = await tx.resignation.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!resignation) throw notFound("Resignation");
    if (resignation.status !== ResignationStatus.CLEARANCE_PENDING) {
      throw new AppError(409, "INVALID_STATUS_TRANSITION", "Clearance can only be updated while resignation is pending");
    }

    const task = await tx.exitClearance.findUnique({
      where: { resignationId_code: { resignationId: id, code } },
      select: { id: true, status: true },
    });
    if (!task) throw notFound("Clearance task");
    const result = await tx.exitClearance.updateMany({
      where: { id: task.id, resignationId: id },
      data: {
        status: input.status,
        completedAt: input.status === ExitClearanceStatus.COMPLETED ? new Date() : null,
      },
    });
    if (!result.count) throw notFound("Clearance task");
    await writeAuditLog(tx, {
      entityType: "EXIT_CLEARANCE",
      entityId: task.id,
      action: "EXIT_CLEARANCE_UPDATED",
      details: { resignation_id: id, code, from_status: task.status, status: input.status },
    });
    const updated = await getResignationWithClearance(tx, id);
    if (!updated) throw notFound("Resignation");
    return toApiResignation(updated);
  });
}

async function getCurrentResignationStatus(id: string) {
  const resignation = await prisma.resignation.findUnique({ where: { id }, select: { status: true } });
  if (!resignation) throw notFound("Resignation");
  return resignation.status;
}

export async function withdrawResignation(id: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const result = await tx.resignation.updateMany({
          where: { id, status: ResignationStatus.CLEARANCE_PENDING },
          data: { status: ResignationStatus.WITHDRAWN },
        });
        if (!result.count) {
          const exists = await tx.resignation.findUnique({ where: { id }, select: { id: true } });
          if (!exists) throw notFound("Resignation");
          throw invalidTransition();
        }
        await writeAuditLog(tx, {
          entityType: "RESIGNATION",
          entityId: id,
          action: "RESIGNATION_WITHDRAWN",
        });
        const resignation = await getResignationWithClearance(tx, id);
        if (!resignation) throw notFound("Resignation");
        return toApiResignation(resignation);
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (retryableDatabaseConflict(error)) {
        const status = await getCurrentResignationStatus(id);
        if (status !== ResignationStatus.CLEARANCE_PENDING) throw invalidTransition();
        if (attempt < 3) continue;
        throw new AppError(503, "DATABASE_BUSY", "Could not serialize resignation withdrawal; retry the request");
      }
      throw error;
    }
  }
  throw new AppError(503, "DATABASE_BUSY", "Could not serialize resignation withdrawal; retry the request");
}

export async function exitEmployee(id: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const resignation = await tx.resignation.findUnique({
          where: { id },
          include: { exitClearances: true },
        });
        if (!resignation) throw notFound("Resignation");
        if (resignation.status !== ResignationStatus.CLEARANCE_PENDING) throw invalidTransition();
        const completedCodes = new Set(
          resignation.exitClearances.filter((clearance) => clearance.status === ExitClearanceStatus.COMPLETED).map((clearance) => clearance.code),
        );
        if (!clearanceOrder.every((code) => completedCodes.has(code))) {
          throw new AppError(409, "EXIT_NOT_READY", "All four clearance tasks must be completed before exit");
        }

        const exitedAt = new Date();
        const changedResignation = await tx.resignation.updateMany({
          where: { id, status: ResignationStatus.CLEARANCE_PENDING },
          data: { status: ResignationStatus.EXITED, exitedAt },
        });
        if (!changedResignation.count) throw invalidTransition();

        const changedEmployee = await tx.employee.updateMany({
          where: { id: resignation.employeeId, deletedAt: null, status: EmployeeStatus.ACTIVE },
          data: { status: EmployeeStatus.RESIGNED },
        });
        if (!changedEmployee.count) {
          throw new AppError(409, "EMPLOYEE_NOT_ACTIVE", "Employee is no longer ACTIVE");
        }
        await writeAuditLog(tx, {
          entityType: "EMPLOYEE",
          entityId: resignation.employeeId,
          action: "EMPLOYEE_EXITED",
          details: { resignation_id: id },
        });

        const updated = await getResignationWithClearance(tx, id);
        if (!updated) throw notFound("Resignation");
        return toApiResignation(updated);
      }, { maxWait: 10000, timeout: 15000 });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (retryableDatabaseConflict(error)) {
        const status = await getCurrentResignationStatus(id);
        if (status !== ResignationStatus.CLEARANCE_PENDING) throw invalidTransition();
        const completedCount = await prisma.exitClearance.count({
          where: { resignationId: id, status: ExitClearanceStatus.COMPLETED },
        });
        if (completedCount !== 4) throw new AppError(409, "EXIT_NOT_READY", "All four clearance tasks must be completed before exit");
        if (attempt < 3) continue;
        throw new AppError(503, "DATABASE_BUSY", "Could not serialize employee exit; retry the request");
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2004") {
        const status = await getCurrentResignationStatus(id);
        if (status !== ResignationStatus.CLEARANCE_PENDING) throw invalidTransition();
        throw new AppError(409, "EXIT_NOT_READY", "All four clearance tasks must be completed before exit");
      }
      throw error;
    }
  }
  throw new AppError(503, "DATABASE_BUSY", "Could not serialize employee exit; retry the request");
}
