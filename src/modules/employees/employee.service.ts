import { EmployeeStatus, Prisma, type Employee } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/AppError";
import { createId } from "../../utils/ids";
import { removeStoredDocumentFiles } from "../documents/document.storage";
import { writeAuditLog } from "../audit/audit.service";
import type { CreateEmployeeInput, EmployeeListInput, PatchEmployeeInput } from "./employee.schemas";

const onboardingCodes = [
  "ID_VERIFICATION",
  "OFFER_LETTER_SIGNED",
  "BANK_DETAILS",
  "TAX_FORMS",
  "ASSET_ALLOCATION",
  "INDUCTION",
] as const;

function errorCode(error: unknown): string | undefined {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
}

function isRetryableWriteConflict(error: unknown): boolean {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : "";
  return code === "P1008" || code === "P2028" || code === "P2034" || /database is locked|busy snapshot/i.test(message);
}

function toApiEmployee(employee: Employee) {
  return {
    id: employee.id,
    employee_code: employee.employeeCode,
    first_name: employee.firstName,
    last_name: employee.lastName,
    email: employee.email,
    phone: employee.phone,
    department_id: employee.departmentId,
    designation: employee.designation,
    date_of_joining: employee.joiningDate,
    employment_type: employee.employmentType,
    status: employee.status,
    manager_id: employee.managerId,
  };
}

function invalidReference(path: string, message: string): AppError {
  return new AppError(400, "VALIDATION_ERROR", message, [{ path, message }]);
}

async function createEmployeeAttempt(input: CreateEmployeeInput) {
  return prisma.$transaction(
    async (tx) => {
      // Updating the singleton row obtains SQLite's writer lock before reading
      // the next number, so concurrent requests cannot reserve the same code.
      const counter = await tx.employeeCodeSequence.update({
        where: { id: 1 },
        data: { lastNumber: { increment: 1 } },
      });

      const department = await tx.department.findUnique({ where: { id: input.department_id } });
      if (!department) {
        throw invalidReference("department_id", "Department does not exist");
      }

      if (input.manager_id) {
        const manager = await tx.employee.findFirst({
          where: { id: input.manager_id, deletedAt: null },
          select: { id: true },
        });
        if (!manager) {
          throw invalidReference("manager_id", "Manager does not exist");
        }
      }

      const employee = await tx.employee.create({
        data: {
          id: createId("emp_"),
          employeeCode: `EMP-${String(counter.lastNumber).padStart(4, "0")}`,
          firstName: input.first_name,
          lastName: input.last_name,
          email: input.email,
          phone: input.phone,
          departmentId: input.department_id,
          designation: input.designation,
          joiningDate: input.date_of_joining,
          employmentType: input.employment_type,
          status: EmployeeStatus.ONBOARDING,
          managerId: input.manager_id ?? null,
        },
      });

      await tx.onboardingTask.createMany({
        data: onboardingCodes.map((code) => ({
          id: createId("task_"),
          employeeId: employee.id,
          code,
          status: "PENDING" as const,
        })),
      });

      await writeAuditLog(tx, {
        entityType: "EMPLOYEE",
        entityId: employee.id,
        action: "EMPLOYEE_CREATED",
        details: { employee_code: employee.employeeCode },
      });

      return employee;
    },
    { maxWait: 10000, timeout: 15000 },
  );
}

export async function createEmployee(input: CreateEmployeeInput) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await createEmployeeAttempt(input);
    } catch (error) {
      const code = errorCode(error);

      if (code === "P2002") {
        const target = error instanceof Prisma.PrismaClientKnownRequestError ? error.meta?.target : undefined;
        if (String(target).toLowerCase().includes("email")) {
          throw new AppError(409, "DUPLICATE_EMAIL", "An employee with this email already exists");
        }
        if (String(target).toLowerCase().includes("employeecode")) {
          if (attempt < 3) continue;
          throw new AppError(409, "EMPLOYEE_CODE_CONFLICT", "Could not allocate the next employee code");
        }
      }

      if (isRetryableWriteConflict(error) && attempt < 3) {
        continue;
      }
      if (code === "P2003") {
        throw invalidReference("department_id", "A referenced department or manager no longer exists");
      }
      if (code === "P2004") {
        throw new AppError(409, "EMPLOYEE_CODE_CONFLICT", "Employee code allocation conflicted; retry the request");
      }
      throw error;
    }
  }

  throw new AppError(409, "EMPLOYEE_CODE_CONFLICT", "Could not allocate the next employee code");
}

export async function getEmployee(id: string) {
  const employee = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
  if (!employee) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
  }
  return employee;
}

export async function listEmployees(input: EmployeeListInput) {
  const where: Prisma.EmployeeWhereInput = {
    deletedAt: null,
    ...(input.status ? { status: input.status } : {}),
    ...(input.department_id ? { departmentId: input.department_id } : {}),
    ...(input.q
      ? {
          OR: [
            { firstName: { contains: input.q } },
            { lastName: { contains: input.q } },
            { email: { contains: input.q } },
          ],
        }
      : {}),
  };

  const [data, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: [{ employeeCode: "asc" }, { id: "asc" }],
      skip: (input.page - 1) * input.page_size,
      take: input.page_size,
    }),
    prisma.employee.count({ where }),
  ]);

  return { data: data.map(toApiEmployee), total };
}

export async function patchEmployee(id: string, input: PatchEmployeeInput) {
  try {
    return await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.findFirst({ where: { id, deletedAt: null } });
      if (!employee) {
        throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
      }
      if (employee.status === EmployeeStatus.RESIGNED) {
        throw new AppError(409, "EMPLOYEE_INACTIVE", "Resigned employees cannot be updated");
      }

      if (input.department_id) {
        const department = await tx.department.findUnique({ where: { id: input.department_id } });
        if (!department) {
          throw invalidReference("department_id", "Department does not exist");
        }
      }
      if (input.manager_id) {
        if (input.manager_id === id) {
          throw invalidReference("manager_id", "An employee cannot be their own manager");
        }
        const manager = await tx.employee.findFirst({
          where: { id: input.manager_id, deletedAt: null },
          select: { id: true },
        });
        if (!manager) {
          throw invalidReference("manager_id", "Manager does not exist");
        }
      }

      const data: Prisma.EmployeeUpdateManyMutationInput = {
        ...(input.first_name !== undefined ? { firstName: input.first_name } : {}),
        ...(input.last_name !== undefined ? { lastName: input.last_name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.department_id !== undefined ? { departmentId: input.department_id } : {}),
        ...(input.designation !== undefined ? { designation: input.designation } : {}),
        ...(input.employment_type !== undefined ? { employmentType: input.employment_type } : {}),
        ...(input.manager_id !== undefined ? { managerId: input.manager_id } : {}),
      };

      const result = await tx.employee.updateMany({
        where: { id, deletedAt: null, status: { not: EmployeeStatus.RESIGNED } },
        data,
      });
      if (result.count === 0) {
        throw new AppError(409, "EMPLOYEE_INACTIVE", "Resigned employees cannot be updated");
      }

      const updated = await tx.employee.findUniqueOrThrow({ where: { id } });
      const changedFields = Object.keys(input);
      await writeAuditLog(tx, {
        entityType: "EMPLOYEE",
        entityId: id,
        action: "EMPLOYEE_UPDATED",
        details: { changed_fields: changedFields },
      });
      return toApiEmployee(updated);
    });
  } catch (error) {
    if (errorCode(error) === "P2002") {
      throw new AppError(409, "DUPLICATE_EMAIL", "An employee with this email already exists");
    }
    throw error;
  }
}

export async function deleteEmployee(id: string): Promise<void> {
  const storagePaths = await prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findFirst({ where: { id, deletedAt: null } });
    if (!employee) {
      throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
    }
    if (employee.status !== EmployeeStatus.ONBOARDING) {
      throw new AppError(409, "DELETE_NOT_ALLOWED", "Only ONBOARDING employees can be deleted");
    }

    await tx.onboardingTask.deleteMany({ where: { employeeId: id } });

    // Unreferenced onboarding documents are removed. Receipt or resignation
    // documents stay attached so deleting an employee never erases evidence
    // referenced by financial or exit records.
    const unreferencedDocuments = await tx.document.findMany({
      where: {
        employeeId: id,
        receiptForExpense: { is: null },
        resignationLetters: { none: {} },
      },
      select: { id: true, storagePath: true },
    });
    if (unreferencedDocuments.length > 0) {
      await tx.document.deleteMany({
        where: { id: { in: unreferencedDocuments.map((document) => document.id) } },
      });
    }

    await tx.employee.update({ where: { id }, data: { deletedAt: new Date() } });
    await writeAuditLog(tx, {
      entityType: "EMPLOYEE",
      entityId: id,
      action: "EMPLOYEE_DELETED",
      details: { soft_deleted: true, removed_document_count: unreferencedDocuments.length },
    });
    return unreferencedDocuments.map((document) => document.storagePath);
  });
  await removeStoredDocumentFiles(storagePaths);
}

export { toApiEmployee };
