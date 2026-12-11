import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma";
import { createApp } from "../src/app";
import { createId } from "../src/utils/ids";
import { currentBusinessDate } from "../src/utils/dates";

const app = createApp();
let departmentId: string;
let approverId: string;

function employeeBody() {
  return {
    first_name: "Expense",
    last_name: "Tester",
    email: `${randomUUID()}@example.test`,
    phone: "+91-9876543210",
    department_id: departmentId,
    designation: "Engineer",
    date_of_joining: "2025-01-01",
    employment_type: "FULL_TIME",
  };
}

async function createEmployee() {
  const response = await request(app).post("/api/v1/employees").send(employeeBody());
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function previousMonthDate(): string {
  const today = currentBusinessDate();
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(1);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function expenseBody(overrides: Record<string, unknown> = {}) {
  return {
    category: "TRAVEL",
    amount: 100,
    currency: "INR",
    expense_date: currentBusinessDate(),
    description: "Client travel expense",
    ...overrides,
  };
}

async function createExpense(employeeId: string, overrides: Record<string, unknown> = {}) {
  const response = await request(app).post(`/api/v1/employees/${employeeId}/expenses`).send(expenseBody(overrides));
  expect(response.status).toBe(201);
  return response.body.data as { id: string; status: string; employee_id: string };
}

async function createExpenseWithReceipt(employeeId: string, overrides: Record<string, unknown> = {}) {
  const receipt = await createReceipt(employeeId);
  return createExpense(employeeId, { ...overrides, receipt_document_id: receipt.id });
}

async function submit(id: string) {
  return request(app).post(`/api/v1/expenses/${id}/submit`).send({});
}

async function createReceipt(employeeId: string, status: "PENDING" | "VERIFIED" | "REJECTED" = "PENDING") {
  return prisma.document.create({
    data: {
      id: createId("doc_"),
      employeeId,
      type: "EXPENSE_RECEIPT",
      fileName: "receipt.png",
      storagePath: `${randomUUID()}.png`,
      mimeType: "image/png",
      fileSize: 32,
      status,
    },
  });
}

async function approve(id: string, approverIdValue = approverId) {
  return request(app).post(`/api/v1/expenses/${id}/approve`).send({ approver_id: approverIdValue });
}

async function reject(id: string, approverIdValue = approverId) {
  return request(app).post(`/api/v1/expenses/${id}/reject`).send({
    approver_id: approverIdValue,
    rejection_reason: "Missing business purpose",
  });
}

beforeAll(async () => {
  const department = await request(app).post("/api/v1/departments").send({ name: `Expenses ${randomUUID()}` });
  expect(department.status).toBe(201);
  departmentId = department.body.data.id;
  approverId = (await createEmployee()).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Expense creation and editing", () => {
  it("creates a paise-backed DRAFT and returns INR as a JSON number", async () => {
    const employee = await createEmployee();
    const response = await request(app).post(`/api/v1/employees/${employee.id}/expenses`).send(expenseBody({ amount: 123.45 }));
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      id: expect.stringMatching(/^exp_/), employee_id: employee.id, amount: 123.45,
      currency: "INR", status: "DRAFT", submitted_at: null, approved_at: null, paid_at: null,
    });
    expect(typeof response.body.data.amount).toBe("number");
    expect(response.body.data.created_at).toMatch(/Z$/);
    const stored = await prisma.expense.findUniqueOrThrow({ where: { id: response.body.data.id } });
    expect(stored.amount).toBe(12345);
  });

  it("rejects invalid category, currency, amount, description, dates, and read-only fields", async () => {
    const employee = await createEmployee();
    const cases = [
      { category: "LODGING" }, { currency: "USD" }, { amount: 0 }, { amount: -1 },
      { amount: 1.001 }, { amount: 500000.01 }, { description: "Nope" },
      { expense_date: "2025-02-29" }, { expense_date: shiftDate(currentBusinessDate(), 1) },
      { expense_date: shiftDate(currentBusinessDate(), -91) }, { status: "SUBMITTED" },
      { employee_id: "emp_other" }, { approver_id: approverId }, { paid_at: new Date().toISOString() },
    ];
    for (const overrides of cases) {
      const response = await request(app).post(`/api/v1/employees/${employee.id}/expenses`).send(expenseBody(overrides));
      expect(response.status, JSON.stringify(overrides)).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("blocks creation for unknown and resigned employees", async () => {
    const unknown = await request(app).post("/api/v1/employees/emp_unknown/expenses").send(expenseBody());
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("RESOURCE_NOT_FOUND");
    const resigned = await createEmployee();
    await prisma.employee.update({ where: { id: resigned.id }, data: { status: "RESIGNED" } });
    const blocked = await request(app).post(`/api/v1/employees/${resigned.id}/expenses`).send(expenseBody());
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("EMPLOYEE_INACTIVE");
  });

  it("allows editing and deleting only while DRAFT", async () => {
    const employee = await createEmployee();
    const draft = await createExpense(employee.id);
    const edited = await request(app).patch(`/api/v1/expenses/${draft.id}`).send({ amount: 250.5, description: "Updated travel expense" });
    expect(edited.status).toBe(200);
    expect(edited.body.data.amount).toBe(250.5);
    expect((await request(app).delete(`/api/v1/expenses/${draft.id}`)).status).toBe(204);

    const submitted = await createExpense(employee.id);
    await submit(submitted.id);
    expect((await request(app).patch(`/api/v1/expenses/${submitted.id}`).send({ description: "Try update expense" })).status).toBe(409);
    expect((await request(app).delete(`/api/v1/expenses/${submitted.id}`)).status).toBe(409);
  });
});

describe("Expense submission and policy limits", () => {
  it("accepts exactly INR 5000 without a receipt and requires one above that amount", async () => {
    const employee = await createEmployee();
    const exact = await createExpense(employee.id, { amount: 5000 });
    expect((await submit(exact.id)).status).toBe(200);
    const over = await createExpense(employee.id, { amount: 5000.01 });
    const missingReceipt = await submit(over.id);
    expect(missingReceipt.status).toBe(422);
    expect(missingReceipt.body.error.code).toBe("RECEIPT_REQUIRED");
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: over.id } })).status).toBe("DRAFT");
  });

  it("accepts pending or verified same-employee receipts and rejects foreign or rejected receipts", async () => {
    const employee = await createEmployee();
    const other = await createEmployee();
    const pendingReceipt = await createReceipt(employee.id, "PENDING");
    const pendingExpense = await createExpense(employee.id, { amount: 5000.01, receipt_document_id: pendingReceipt.id });
    expect((await submit(pendingExpense.id)).status).toBe(200);

    const verifiedReceipt = await createReceipt(employee.id, "VERIFIED");
    const verifiedExpense = await createExpense(employee.id, { amount: 5000.02, receipt_document_id: verifiedReceipt.id });
    expect((await submit(verifiedExpense.id)).status).toBe(200);

    const foreignReceipt = await createReceipt(other.id);
    const foreignExpense = await createExpense(employee.id, { amount: 5001 });
    await prisma.expense.update({ where: { id: foreignExpense.id }, data: { receiptDocumentId: foreignReceipt.id } });
    expect((await submit(foreignExpense.id)).status).toBe(400);

    const rejectedReceipt = await createReceipt(employee.id, "REJECTED");
    const rejectedExpense = await createExpense(employee.id, { amount: 5001 });
    await prisma.expense.update({ where: { id: rejectedExpense.id }, data: { receiptDocumentId: rejectedReceipt.id } });
    expect((await submit(rejectedExpense.id)).status).toBe(400);
  });

  it("revalidates a draft date on submission", async () => {
    const employee = await createEmployee();
    const expense = await createExpense(employee.id);
    await prisma.expense.update({ where: { id: expense.id }, data: { expenseDate: shiftDate(currentBusinessDate(), -91) } });
    const response = await submit(expense.id);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } })).status).toBe("DRAFT");
  });

  it("enforces category monthly limits, accepts the exact limit, and excludes rejected expenses", async () => {
    const employee = await createEmployee();
    const first = await createExpenseWithReceipt(employee.id, { category: "TRAVEL", amount: 30000 });
    const exact = await createExpenseWithReceipt(employee.id, { category: "TRAVEL", amount: 20000 });
    expect((await submit(first.id)).status).toBe(200);
    expect((await submit(exact.id)).status).toBe(200);
    const over = await createExpense(employee.id, { category: "TRAVEL", amount: 0.01 });
    const rejectedByLimit = await submit(over.id);
    expect(rejectedByLimit.status).toBe(422);
    expect(rejectedByLimit.body.error.code).toBe("POLICY_LIMIT_EXCEEDED");

    const otherEmployee = await createEmployee();
    const rejected = await createExpenseWithReceipt(otherEmployee.id, { category: "OTHER", amount: 25000 });
    await submit(rejected.id);
    await reject(rejected.id);
    const replacement = await createExpenseWithReceipt(otherEmployee.id, { category: "OTHER", amount: 25000 });
    expect((await submit(replacement.id)).status).toBe(200);
  });

  it("calculates different months and categories independently", async () => {
    const employee = await createEmployee();
    const thisMonth = await createExpenseWithReceipt(employee.id, { category: "MEALS", amount: 25000 });
    const lastMonth = await createExpenseWithReceipt(employee.id, { category: "MEALS", amount: 25000, expense_date: previousMonthDate() });
    const differentCategory = await createExpenseWithReceipt(employee.id, { category: "SOFTWARE", amount: 25000 });
    expect((await submit(thisMonth.id)).status).toBe(200);
    expect((await submit(lastMonth.id)).status).toBe(200);
    expect((await submit(differentCategory.id)).status).toBe(200);
  });

  it("serializes concurrent submissions so monthly limits cannot be exceeded", async () => {
    const employee = await createEmployee();
    const a = await createExpenseWithReceipt(employee.id, { category: "MEALS", amount: 15000 });
    const b = await createExpenseWithReceipt(employee.id, { category: "MEALS", amount: 15000 });
    const responses = await Promise.all([submit(a.id), submit(b.id)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 422]);
    expect(responses.find((response) => response.status === 422)?.body.error.code).toBe("POLICY_LIMIT_EXCEEDED");
  });
});

describe("Expense review and payment", () => {
  it("allows payment only for APPROVED expenses", async () => {
    const employee = await createEmployee();
    const draft = await createExpense(employee.id);
    const response = await request(app).post(`/api/v1/expenses/${draft.id}/pay`).send({});
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("INVALID_STATUS_TRANSITION");
    expect((await request(app).post("/api/v1/expenses/exp_missing/pay").send({})).status).toBe(404);
  });

  it("approves a submitted claim and rejects self-approval or unknown approvers", async () => {
    const employee = await createEmployee();
    const expense = await createExpense(employee.id);
    await submit(expense.id);
    const self = await approve(expense.id, employee.id);
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_APPROVAL");
    const unknownApprover = await approve(expense.id, "emp_unknown");
    expect(unknownApprover.status).toBe(404);
    expect(unknownApprover.body.error.code).toBe("RESOURCE_NOT_FOUND");
    const approved = await approve(expense.id);
    expect(approved.status).toBe(200);
    expect(approved.body.data).toMatchObject({ status: "APPROVED", approver_id: approverId });
    expect(approved.body.data.approved_at).toMatch(/Z$/);
    expect((await approve(expense.id)).status).toBe(409);
  });

  it("rejects submitted claims and applies self-review restriction to rejection", async () => {
    const employee = await createEmployee();
    const expense = await createExpense(employee.id);
    await submit(expense.id);
    const self = await reject(expense.id, employee.id);
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_APPROVAL");
    const rejected = await reject(expense.id);
    expect(rejected.status).toBe(200);
    expect(rejected.body.data).toMatchObject({ status: "REJECTED", rejection_reason: "Missing business purpose" });
  });

  it("allows exactly one concurrent approval or rejection", async () => {
    const employee = await createEmployee();
    const expense = await createExpense(employee.id);
    await submit(expense.id);
    const responses = await Promise.all([approve(expense.id), reject(expense.id)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });

  it("pays approved expenses once and preserves the original paid_at timestamp", async () => {
    const employee = await createEmployee();
    const expense = await createExpense(employee.id);
    await submit(expense.id);
    await approve(expense.id);
    const paid = await request(app).post(`/api/v1/expenses/${expense.id}/pay`).send({});
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe("PAID");
    const originalPaidAt = paid.body.data.paid_at as string;
    expect(originalPaidAt).toMatch(/Z$/);
    const duplicate = await request(app).post(`/api/v1/expenses/${expense.id}/pay`).send({});
    expect(duplicate.status).toBe(409);
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } })).paidAt?.toISOString()).toBe(originalPaidAt);
  });

  it("returns one success and conflicts for all concurrent duplicate payment requests", async () => {
    const employee = await createEmployee();
    const expense = await createExpense(employee.id);
    await submit(expense.id);
    await approve(expense.id);
    const responses = await Promise.all(Array.from({ length: 4 }, () => request(app).post(`/api/v1/expenses/${expense.id}/pay`).send({})));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409, 409, 409]);
    const paidAtValues = responses.filter((response) => response.status === 200).map((response) => response.body.data.paid_at);
    const stored = await prisma.expense.findUniqueOrThrow({ where: { id: expense.id } });
    expect(paidAtValues).toHaveLength(1);
    expect(stored.paidAt?.toISOString()).toBe(paidAtValues[0]);
    expect(await prisma.auditLog.count({ where: { entityType: "EXPENSE", entityId: expense.id, action: "EXPENSE_PAID" } })).toBe(1);
  });

  it("blocks new drafts and submissions after resignation while allowing existing claims to clear", async () => {
    const employee = await createEmployee();
    const toApprove = await createExpense(employee.id);
    const toReject = await createExpense(employee.id);
    const toPay = await createExpense(employee.id);
    const newSubmission = await createExpense(employee.id);
    await Promise.all([submit(toApprove.id), submit(toReject.id), submit(toPay.id)]);
    await approve(toPay.id);
    await prisma.employee.update({ where: { id: employee.id }, data: { status: "RESIGNED" } });

    const newDraft = await request(app).post(`/api/v1/employees/${employee.id}/expenses`).send(expenseBody());
    expect(newDraft.status).toBe(409);
    const blockedSubmit = await submit(newSubmission.id);
    expect(blockedSubmit.status).toBe(409);
    expect(blockedSubmit.body.error.code).toBe("EMPLOYEE_INACTIVE");

    expect((await approve(toApprove.id)).status).toBe(200);
    expect((await reject(toReject.id)).status).toBe(200);
    expect((await request(app).post(`/api/v1/expenses/${toPay.id}/pay`).send({})).status).toBe(200);
    expect((await request(app).get(`/api/v1/expenses/${toPay.id}`)).body.data.status).toBe("PAID");
  });

  it("lists expenses with pagination and filters and returns 404 for unknown resources", async () => {
    const employee = await createEmployee();
    await createExpense(employee.id, { category: "TRAVEL" });
    await createExpense(employee.id, { category: "MEALS" });
    const page = await request(app).get(`/api/v1/employees/${employee.id}/expenses?page=1&page_size=1`);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toMatchObject({ page: 1, page_size: 1, total: 2 });
    const filtered = await request(app).get(`/api/v1/employees/${employee.id}/expenses?status=DRAFT&category=TRAVEL`);
    expect(filtered.body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/expenses/exp_missing")).status).toBe(404);
    expect((await request(app).get("/api/v1/employees/emp_missing/expenses")).status).toBe(404);
  });
});
