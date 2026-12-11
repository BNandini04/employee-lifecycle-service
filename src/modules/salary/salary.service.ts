import { EmployeeStatus, Prisma, type Salary } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/AppError";
import { createId } from "../../utils/ids";
import { currentBusinessDate, previousCalendarDate } from "../../utils/dates";
import { writeAuditLog } from "../audit/audit.service";
import type { CreateSalaryInput } from "./salary.schemas";

const MAX_DATABASE_INT = 2_147_483_647;

function errorCode(error: unknown): string | undefined {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
}

function isRetryableWriteConflict(error: unknown): boolean {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : "";
  return (
    code === "P1008" ||
    code === "P2028" ||
    code === "P2034" ||
    /database is locked|busy snapshot|SQLITE_BUSY/i.test(message)
  );
}

function toPaise(value: number): number {
  return Math.round(value * 100);
}

function calculateSalary(input: CreateSalaryInput) {
  const base = toPaise(input.base);
  const hra = toPaise(input.hra);
  const specialAllowance = toPaise(input.special_allowance);
  const pfDeduction = toPaise(input.pf_deduction);
  const taxDeduction = toPaise(input.tax_deduction);
  const grossSalary = base + hra + specialAllowance;
  const netSalary = grossSalary - pfDeduction - taxDeduction;
  const annualCtc = grossSalary * 12;

  if (netSalary < 0) {
    throw new AppError(400, "NET_SALARY_NEGATIVE", "Deductions cannot exceed gross salary");
  }
  if (![grossSalary, netSalary, annualCtc].every((amount) => Number.isSafeInteger(amount) && amount <= MAX_DATABASE_INT)) {
    throw new AppError(400, "VALIDATION_ERROR", "Calculated salary exceeds the supported INR range");
  }

  return { base, hra, specialAllowance, pfDeduction, taxDeduction, grossSalary, netSalary, annualCtc };
}

function toApiSalary(salary: Salary) {
  return {
    id: salary.id,
    employee_id: salary.employeeId,
    base: salary.base / 100,
    hra: salary.hra / 100,
    special_allowance: salary.specialAllowance / 100,
    pf_deduction: salary.pfDeduction / 100,
    tax_deduction: salary.taxDeduction / 100,
    gross: salary.grossSalary / 100,
    net: salary.netSalary / 100,
    gross_salary: salary.grossSalary / 100,
    net_salary: salary.netSalary / 100,
    annual_ctc: salary.annualCtc / 100,
    currency: salary.currency,
    effective_from: salary.effectiveFrom,
    effective_to: salary.effectiveTo,
    created_at: salary.createdAt,
    updated_at: salary.updatedAt,
  };
}

function overlapError(): AppError {
  return new AppError(409, "SALARY_PERIOD_OVERLAP", "Salary periods cannot overlap or rewrite an existing period");
}

async function createSalaryAttempt(employeeId: string, input: CreateSalaryInput) {
  const calculated = calculateSalary(input);

  return prisma.$transaction(
    async (tx) => {
      const employee = await tx.employee.findFirst({
        where: { id: employeeId, deletedAt: null },
        select: { id: true, status: true, joiningDate: true },
      });
      if (!employee) {
        throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
      }
      if (employee.status === EmployeeStatus.RESIGNED) {
        throw new AppError(409, "EMPLOYEE_INACTIVE", "Salary cannot be assigned to a resigned employee");
      }
      if (input.effective_from < employee.joiningDate) {
        throw new AppError(400, "VALIDATION_ERROR", "effective_from must be on or after date_of_joining", [
          { path: "effective_from", message: "Must be on or after the employee's date_of_joining" },
        ]);
      }

      const previous = await tx.salary.findFirst({
        where: { employeeId },
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
      });

      // Revisions are appended in effective-date order. Updating only the
      // previous open period's end date preserves its salary components while
      // allowing a past-dated revision that does not overlap existing history.
      if (previous && input.effective_from <= previous.effectiveFrom) {
        throw overlapError();
      }
      if (previous?.effectiveTo && input.effective_from <= previous.effectiveTo) {
        throw overlapError();
      }

      if (previous?.effectiveTo === null) {
        await tx.salary.update({
          where: { id: previous.id },
          data: { effectiveTo: previousCalendarDate(input.effective_from) },
        });
      }

      const salary = await tx.salary.create({
        data: {
          id: createId("sal_"),
          employeeId,
          ...calculated,
          currency: input.currency,
          effectiveFrom: input.effective_from,
          effectiveTo: null,
        },
      });

      await writeAuditLog(tx, {
        entityType: "SALARY",
        entityId: salary.id,
        action: previous ? "SALARY_REVISED" : "SALARY_ASSIGNED",
        details: {
          employee_id: employeeId,
          effective_from: salary.effectiveFrom,
          previous_salary_id: previous?.id ?? null,
        },
      });

      return toApiSalary(salary);
    },
    { maxWait: 10000, timeout: 15000 },
  );
}

export async function assignSalary(employeeId: string, input: CreateSalaryInput) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await createSalaryAttempt(employeeId, input);
    } catch (error) {
      const code = errorCode(error);
      if (code === "P2002" || code === "P2004") {
        throw overlapError();
      }
      if (isRetryableWriteConflict(error) && attempt < 3) {
        continue;
      }
      if (code === "P2003") {
        throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
      }
      throw error;
    }
  }

  throw overlapError();
}

export async function getCurrentSalary(employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true },
  });
  if (!employee) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
  }

  const today = currentBusinessDate();
  const salary = await prisma.salary.findFirst({
    where: {
      employeeId,
      effectiveFrom: { lte: today },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
  if (!salary) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "No salary is currently effective for this employee");
  }

  return toApiSalary(salary);
}

export async function getSalaryHistory(employeeId: string, skip: number, take: number) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true },
  });
  if (!employee) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
  }

  const [salaries, total] = await Promise.all([
    prisma.salary.findMany({
      where: { employeeId },
      orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
      skip,
      take,
    }),
    prisma.salary.count({ where: { employeeId } }),
  ]);

  return { data: salaries.map(toApiSalary), total };
}
