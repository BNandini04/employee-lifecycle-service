import { EmployeeStatus, ExpenseCategory, ExpenseStatus, Prisma, type Expense, type PrismaClient } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/AppError";
import { currentBusinessDate } from "../../utils/dates";
import { createId } from "../../utils/ids";
import { writeAuditLog } from "../audit/audit.service";
import type {
  ApproveExpenseInput,
  CreateExpenseInput,
  ListExpensesInput,
  PatchExpenseInput,
  RejectExpenseInput,
} from "./expense.schemas";

const categoryMonthlyLimitsPaise: Record<ExpenseCategory, number> = {
  TRAVEL: 5_000_000,
  MEALS: 2_500_000,
  EQUIPMENT: 10_000_000,
  SOFTWARE: 5_000_000,
  OTHER: 2_500_000,
};
const receiptRequiredAbovePaise = 500_000;
const includedInLimitStatuses: ExpenseStatus[] = ["SUBMITTED", "APPROVED", "PAID"];
type DatabaseClient = Prisma.TransactionClient | PrismaClient;

function isRetryableWriteConflict(error: unknown): boolean {
  const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
  const message = error instanceof Error ? error.message : "";
  return ["P1008", "P2028", "P2034"].includes(code) || /database is locked|busy snapshot|SQLITE_BUSY/i.test(message);
}

function dateCutoff(days: number): string {
  const date = new Date(`${currentBusinessDate()}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function validateExpenseDate(value: string): void {
  const today = currentBusinessDate();
  if (value > today || value < dateCutoff(90)) {
    throw new AppError(400, "VALIDATION_ERROR", "expense_date must be within the last 90 days and cannot be in the future", [
      { path: "expense_date", message: "Must be today or within the previous 90 calendar days" },
    ]);
  }
}

function toApiExpense(expense: Expense) {
  return {
    id: expense.id,
    employee_id: expense.employeeId,
    category: expense.category,
    amount: expense.amount / 100,
    currency: expense.currency,
    expense_date: expense.expenseDate,
    description: expense.description,
    receipt_document_id: expense.receiptDocumentId,
    status: expense.status,
    approver_id: expense.approverId,
    rejection_reason: expense.rejectionReason,
    submitted_at: expense.submittedAt?.toISOString() ?? null,
    approved_at: expense.approvedAt?.toISOString() ?? null,
    paid_at: expense.paidAt?.toISOString() ?? null,
    created_at: expense.createdAt.toISOString(),
    updated_at: expense.updatedAt.toISOString(),
  };
}

function notFound(kind = "Expense"): AppError {
  return new AppError(404, "RESOURCE_NOT_FOUND", `${kind} was not found`);
}

function invalidTransition(): AppError {
  return new AppError(409, "INVALID_STATUS_TRANSITION", "Expense status does not allow this action");
}

async function assertEmployee(employeeId: string, allowResigned = false, db: DatabaseClient = prisma) {
  const employee = await db.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!employee) throw notFound("Employee");
  if (!allowResigned && employee.status === EmployeeStatus.RESIGNED) {
    throw new AppError(409, "EMPLOYEE_INACTIVE", "Resigned employees cannot create or submit expenses");
  }
  return employee;
}

async function validateReceipt(
  employeeId: string,
  receiptDocumentId: string | null | undefined,
  db: DatabaseClient = prisma,
) {
  if (!receiptDocumentId) return;
  const receipt = await db.document.findUnique({ where: { id: receiptDocumentId } });
  if (!receipt || receipt.employeeId !== employeeId) {
    throw new AppError(400, "VALIDATION_ERROR", "receipt_document_id must reference a document belonging to the employee", [
      { path: "receipt_document_id", message: "Document does not belong to this employee" },
    ]);
  }
  if (receipt.status === "REJECTED") {
    throw new AppError(400, "VALIDATION_ERROR", "A rejected document cannot be used as an expense receipt", [
      { path: "receipt_document_id", message: "Receipt document was rejected" },
    ]);
  }
}

export async function createExpense(employeeId: string, input: CreateExpenseInput) {
  validateExpenseDate(input.expense_date);
  try {
    const expense = await prisma.$transaction(async (tx) => {
      await assertEmployee(employeeId, false, tx);
      await validateReceipt(employeeId, input.receipt_document_id, tx);
      const expense = await tx.expense.create({
        data: {
          id: createId("exp_"),
          employeeId,
          category: input.category,
          amount: Math.round(input.amount * 100),
          currency: input.currency,
          expenseDate: input.expense_date,
          description: input.description,
          receiptDocumentId: input.receipt_document_id ?? null,
          status: ExpenseStatus.DRAFT,
        },
      });
      await writeAuditLog(tx, {
        entityType: "EXPENSE",
        entityId: expense.id,
        action: "EXPENSE_CREATED",
        details: { category: expense.category, amount_paise: expense.amount },
      });
      return expense;
    });
    return toApiExpense(expense);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(409, "RECEIPT_ALREADY_USED", "This receipt is already attached to another expense");
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw new AppError(400, "VALIDATION_ERROR", "A referenced employee or receipt does not exist");
    }
    throw error;
  }
}

export async function listEmployeeExpenses(employeeId: string, input: ListExpensesInput) {
  await assertEmployee(employeeId, true);
  const where: Prisma.ExpenseWhereInput = {
    employeeId,
    ...(input.status ? { status: input.status } : {}),
    ...(input.category ? { category: input.category } : {}),
  };
  const [expenses, total] = await Promise.all([
    prisma.expense.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (input.page - 1) * input.page_size,
      take: input.page_size,
    }),
    prisma.expense.count({ where }),
  ]);
  return { data: expenses.map(toApiExpense), total };
}

export async function getExpense(id: string) {
  const expense = await prisma.expense.findUnique({ where: { id } });
  if (!expense) throw notFound();
  return toApiExpense(expense);
}

export async function patchExpense(id: string, input: PatchExpenseInput) {
  try {
    return await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.findUnique({ where: { id } });
    if (!expense) throw notFound();
    if (expense.status !== ExpenseStatus.DRAFT) throw invalidTransition();

    const candidateDate = input.expense_date ?? expense.expenseDate;
    validateExpenseDate(candidateDate);
    const candidateAmount = input.amount === undefined ? expense.amount : Math.round(input.amount * 100);
    const candidateReceipt = input.receipt_document_id === undefined ? expense.receiptDocumentId : input.receipt_document_id;
    if (candidateReceipt) {
      const receipt = await tx.document.findUnique({ where: { id: candidateReceipt } });
      if (!receipt || receipt.employeeId !== expense.employeeId || receipt.status === "REJECTED") {
        throw new AppError(400, "VALIDATION_ERROR", "receipt_document_id must reference a non-rejected document belonging to the employee", [
          { path: "receipt_document_id", message: "Receipt document is invalid" },
        ]);
      }
    }

    const update = await tx.expense.updateMany({
      where: { id, status: ExpenseStatus.DRAFT },
      data: {
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.amount !== undefined ? { amount: candidateAmount } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.expense_date !== undefined ? { expenseDate: candidateDate } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.receipt_document_id !== undefined ? { receiptDocumentId: input.receipt_document_id } : {}),
      },
    });
    if (!update.count) throw invalidTransition();
    const updated = await tx.expense.findUniqueOrThrow({ where: { id } });
    await writeAuditLog(tx, {
      entityType: "EXPENSE",
      entityId: id,
      action: "EXPENSE_UPDATED",
      details: { changed_fields: Object.keys(input) },
    });
    return toApiExpense(updated);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(409, "RECEIPT_ALREADY_USED", "This receipt is already attached to another expense");
    }
    throw error;
  }
}

export async function deleteExpense(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!expense) throw notFound();
    if (expense.status !== ExpenseStatus.DRAFT) throw invalidTransition();
    const result = await tx.expense.deleteMany({ where: { id, status: ExpenseStatus.DRAFT } });
    if (!result.count) throw invalidTransition();
    await writeAuditLog(tx, { entityType: "EXPENSE", entityId: id, action: "EXPENSE_DELETED" });
  });
}

function monthRange(expenseDate: string) {
  const month = expenseDate.slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${nextMonth}-01` };
}

async function submitExpenseAttempt(id: string) {
  return prisma.$transaction(async (tx) => {
    const expense = await tx.expense.findUnique({ where: { id } });
    if (!expense) throw notFound();
    if (expense.status !== ExpenseStatus.DRAFT) throw invalidTransition();

    const employee = await tx.employee.findFirst({
      where: { id: expense.employeeId, deletedAt: null },
      select: { status: true },
    });
    if (!employee) throw notFound("Employee");
    if (employee.status === EmployeeStatus.RESIGNED) {
      throw new AppError(409, "EMPLOYEE_INACTIVE", "Resigned employees cannot submit new expenses");
    }
    validateExpenseDate(expense.expenseDate);

    if (expense.amount > receiptRequiredAbovePaise && !expense.receiptDocumentId) {
      throw new AppError(422, "RECEIPT_REQUIRED", "A receipt is required for expenses above INR 5000");
    }
    if (expense.receiptDocumentId) {
      const receipt = await tx.document.findUnique({ where: { id: expense.receiptDocumentId } });
      if (!receipt || receipt.employeeId !== expense.employeeId) {
        throw new AppError(400, "VALIDATION_ERROR", "Receipt must belong to the employee");
      }
      if (receipt.status === "REJECTED") {
        throw new AppError(400, "VALIDATION_ERROR", "A rejected document cannot be used as an expense receipt");
      }
    }

    const submittedAt = new Date();
    const changed = await tx.expense.updateMany({
      where: { id, status: ExpenseStatus.DRAFT },
      data: { status: ExpenseStatus.SUBMITTED, submittedAt },
    });
    if (!changed.count) throw invalidTransition();

    const { start, end } = monthRange(expense.expenseDate);
    const total = await tx.expense.aggregate({
      where: {
        employeeId: expense.employeeId,
        category: expense.category,
        expenseDate: { gte: start, lt: end },
        status: { in: includedInLimitStatuses },
      },
      _sum: { amount: true },
    });
    if ((total._sum.amount ?? 0) > categoryMonthlyLimitsPaise[expense.category]) {
      throw new AppError(422, "POLICY_LIMIT_EXCEEDED", "Monthly expense category limit would be exceeded");
    }
    await writeAuditLog(tx, {
      entityType: "EXPENSE",
      entityId: id,
      action: "EXPENSE_SUBMITTED",
      details: { category: expense.category, amount_paise: expense.amount },
    });
    return toApiExpense(await tx.expense.findUniqueOrThrow({ where: { id } }));
  }, { maxWait: 10000, timeout: 15000 });
}

export async function submitExpense(id: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await submitExpenseAttempt(id);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isRetryableWriteConflict(error)) {
        const latest = await prisma.expense.findUnique({ where: { id }, select: { status: true } });
        if (!latest) throw notFound();
        if (latest.status !== ExpenseStatus.DRAFT) throw invalidTransition();
        if (attempt < 3) continue;
        throw new AppError(503, "DATABASE_BUSY", "Could not serialize expense submission; retry the request");
      }
      throw error;
    }
  }
  throw new AppError(503, "DATABASE_BUSY", "Could not serialize expense submission; retry the request");
}

async function getApprover(approverId: string) {
  const approver = await prisma.employee.findFirst({
    where: { id: approverId, deletedAt: null },
    select: { id: true },
  });
  if (!approver) throw notFound("Approver");
}

async function submittedTransition(
  id: string,
  input: ApproveExpenseInput | RejectExpenseInput,
  status: "APPROVED" | "REJECTED",
) {
  await getApprover(input.approver_id);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const expense = await tx.expense.findUnique({ where: { id } });
        if (!expense) throw notFound();
        if (expense.employeeId === input.approver_id) {
          throw new AppError(403, "SELF_APPROVAL", "Employees cannot review their own expenses");
        }
        const updated = await tx.expense.updateMany({
          where: { id, status: ExpenseStatus.SUBMITTED },
          data: {
            status,
            approverId: input.approver_id,
            ...(status === ExpenseStatus.APPROVED
              ? { approvedAt: new Date(), rejectionReason: null }
              : { rejectionReason: (input as RejectExpenseInput).rejection_reason, approvedAt: null }),
          },
        });
        if (!updated.count) {
          const latest = await tx.expense.findUnique({ where: { id }, select: { id: true } });
          if (!latest) throw notFound();
          throw invalidTransition();
        }
        const updatedExpense = await tx.expense.findUniqueOrThrow({ where: { id } });
        await writeAuditLog(tx, {
          entityType: "EXPENSE",
          entityId: id,
          action: status === ExpenseStatus.APPROVED ? "EXPENSE_APPROVED" : "EXPENSE_REJECTED",
          actorId: input.approver_id,
          details: { amount_paise: updatedExpense.amount, category: updatedExpense.category },
        });
        return toApiExpense(updatedExpense);
      }, { maxWait: 10000, timeout: 15000 });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (isRetryableWriteConflict(error)) {
        const latest = await prisma.expense.findUnique({ where: { id }, select: { status: true } });
        if (!latest) throw notFound();
        if (latest.status !== ExpenseStatus.SUBMITTED) throw invalidTransition();
        if (attempt < 3) continue;
        throw new AppError(503, "DATABASE_BUSY", "Could not serialize expense review; retry the request");
      }
      throw error;
    }
  }
  throw new AppError(503, "DATABASE_BUSY", "Could not serialize expense review; retry the request");
}

export async function approveExpense(id: string, input: ApproveExpenseInput) {
  return submittedTransition(id, input, ExpenseStatus.APPROVED);
}

export async function rejectExpense(id: string, input: RejectExpenseInput) {
  return submittedTransition(id, input, ExpenseStatus.REJECTED);
}

export async function payExpense(id: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const paidAt = new Date();
        const result = await tx.expense.updateMany({
          where: { id, status: ExpenseStatus.APPROVED, paidAt: null },
          data: { status: ExpenseStatus.PAID, paidAt },
        });
        if (result.count !== 1) {
          const latest = await tx.expense.findUnique({ where: { id }, select: { id: true } });
          if (!latest) throw notFound();
          throw invalidTransition();
        }
        const paidExpense = await tx.expense.findUniqueOrThrow({ where: { id } });
        await writeAuditLog(tx, {
          entityType: "EXPENSE",
          entityId: id,
          action: "EXPENSE_PAID",
          details: { amount_paise: paidExpense.amount, currency: paidExpense.currency },
        });
        return toApiExpense(paidExpense);
      }, { maxWait: 10000, timeout: 15000 });
    } catch (error) {
      if (error instanceof AppError) throw error;
      const isPaymentConstraint = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2004";
      if (isRetryableWriteConflict(error) || isPaymentConstraint) {
        const latest = await prisma.expense.findUnique({ where: { id }, select: { status: true, paidAt: true } });
        if (!latest) throw notFound();
        if (latest.status !== ExpenseStatus.APPROVED || latest.paidAt !== null) throw invalidTransition();
        if (attempt < 3) continue;
        throw new AppError(503, "DATABASE_BUSY", "Could not record expense payment; retry the request");
      }
      throw error;
    }
  }
  throw new AppError(503, "DATABASE_BUSY", "Could not record expense payment; retry the request");
}
