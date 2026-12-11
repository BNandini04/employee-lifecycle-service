import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma";
import { createApp } from "../src/app";
import { currentBusinessDate } from "../src/utils/dates";
import { createId } from "../src/utils/ids";

const app = createApp();
let departmentId: string;
let approverId: string;

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function previousMonthDate() {
  const firstOfMonth = new Date(`${currentBusinessDate().slice(0, 7)}-01T00:00:00.000Z`);
  firstOfMonth.setUTCDate(0);
  return firstOfMonth.toISOString().slice(0, 10);
}

async function createEmployee(status: "ONBOARDING" | "ACTIVE" | "RESIGNED" = "ACTIVE") {
  const response = await request(app).post("/api/v1/employees").send({
    first_name: "Audit",
    last_name: "Subject",
    email: `${randomUUID()}@example.test`,
    phone: "+91-9876543210",
    department_id: departmentId,
    designation: "Engineer",
    date_of_joining: "2025-01-01",
    employment_type: "FULL_TIME",
  });
  expect(response.status).toBe(201);
  if (status !== "ONBOARDING") await prisma.employee.update({ where: { id: response.body.data.id }, data: { status } });
  return response.body.data as { id: string };
}

function expenseBody(overrides: Record<string, unknown> = {}) {
  return {
    category: "TRAVEL",
    amount: 100,
    currency: "INR",
    expense_date: currentBusinessDate(),
    description: "Audit trail expense",
    ...overrides,
  };
}

async function createExpense(employeeId: string, overrides: Record<string, unknown> = {}) {
  const response = await request(app).post(`/api/v1/employees/${employeeId}/expenses`).send(expenseBody(overrides));
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

async function createStoredDocument(employeeId: string, type: "ID_PROOF" | "OFFER_LETTER" | "RESIGNATION_LETTER", status: "PENDING" | "VERIFIED" = "VERIFIED") {
  return prisma.document.create({
    data: {
      id: createId("doc_"),
      employeeId,
      type,
      fileName: "test.pdf",
      storagePath: `${randomUUID()}.pdf`,
      mimeType: "application/pdf",
      fileSize: 32,
      status,
      verifiedById: status === "VERIFIED" ? approverId : null,
      verifiedAt: status === "VERIFIED" ? new Date() : null,
    },
  });
}

async function uploadOtherDocument(employeeId: string) {
  return request(app).post(`/api/v1/employees/${employeeId}/documents`)
    .field("doc_type", "OTHER")
    .attach("file", Buffer.from("%PDF-1.7\nAudit test"), { filename: "audit.pdf", contentType: "application/pdf" });
}

async function completeOnboarding(employeeId: string) {
  const taskIds: string[] = [];
  for (const code of ["ID_VERIFICATION", "OFFER_LETTER_SIGNED", "BANK_DETAILS", "TAX_FORMS", "ASSET_ALLOCATION", "INDUCTION"]) {
    const response = await request(app).patch(`/api/v1/employees/${employeeId}/onboarding/tasks/${code}`).send({ status: "COMPLETED" });
    expect(response.status).toBe(200);
    taskIds.push(response.body.data.id as string);
  }
  return taskIds;
}

async function verifyDocument(documentId: string, verifiedBy: string) {
  return request(app).patch(`/api/v1/documents/${documentId}`).send({ status: "VERIFIED", verified_by: verifiedBy });
}

beforeAll(async () => {
  const department = await request(app).post("/api/v1/departments").send({ name: `Audit ${randomUUID()}` });
  expect(department.status).toBe(201);
  departmentId = department.body.data.id;
  approverId = (await createEmployee()).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Monthly expense summary", () => {
  it("returns zero-filled status and category breakdowns for an empty valid month", async () => {
    const response = await request(app).get("/api/v1/reports/expenses/summary?month=1999-02");
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      month: "1999-02", currency: "INR", total_claim_count: 0, total_claimed_amount: 0,
      paid_claim_count: 0, paid_amount: 0,
    });
    expect(response.body.data.by_status).toHaveLength(5);
    expect(response.body.data.by_status.every((row: { claim_count: number; total_amount: number }) => row.claim_count === 0 && row.total_amount === 0)).toBe(true);
    expect(response.body.data.by_category).toHaveLength(5);
    expect(response.body.data.by_category.every((row: { claim_count: number; total_amount: number }) => row.claim_count === 0 && row.total_amount === 0)).toBe(true);
  });

  it("validates the required month parameter and month range", async () => {
    for (const query of ["", "?month=2026-1", "?month=2026-00", "?month=2026-13", "?month=nope"]) {
      const response = await request(app).get(`/api/v1/reports/expenses/summary${query}`);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("aggregates integer paise by status and category, excludes other months, and includes resigned employees", async () => {
    const employee = await createEmployee("ACTIVE");
    const month = "2020-06";
    const fixtures = [
      { category: "TRAVEL" as const, amount: 1234, status: "DRAFT" as const },
      { category: "MEALS" as const, amount: 2345, status: "SUBMITTED" as const },
      { category: "EQUIPMENT" as const, amount: 3456, status: "APPROVED" as const },
      { category: "SOFTWARE" as const, amount: 4567, status: "REJECTED" as const },
      { category: "OTHER" as const, amount: 5678, status: "PAID" as const },
    ];
    for (const [index, fixture] of fixtures.entries()) {
      const row = await prisma.expense.create({
        data: {
          id: createId("exp_"), employeeId: employee.id, category: fixture.category, amount: fixture.amount,
          currency: "INR", expenseDate: "2020-06-10", description: `Report fixture ${index}`,
        },
      });
      if (fixture.status !== "DRAFT") {
        await prisma.expense.update({ where: { id: row.id }, data: { status: "SUBMITTED", submittedAt: new Date() } });
      }
      if (fixture.status === "APPROVED" || fixture.status === "PAID") {
        await prisma.expense.update({ where: { id: row.id }, data: { status: "APPROVED", approvedAt: new Date(), approverId } });
      }
      if (fixture.status === "REJECTED") {
        await prisma.expense.update({ where: { id: row.id }, data: { status: "REJECTED", approverId, rejectionReason: "Report fixture" } });
      }
      if (fixture.status === "PAID") {
        await prisma.expense.update({ where: { id: row.id }, data: { status: "PAID", paidAt: new Date() } });
      }
    }
    await prisma.expense.create({
      data: {
        id: createId("exp_"), employeeId: employee.id, category: "TRAVEL", amount: 9999,
        currency: "INR", expenseDate: "2020-05-15", description: "Other month fixture",
      },
    });
    await prisma.employee.update({ where: { id: employee.id }, data: { status: "RESIGNED" } });

    const response = await request(app).get(`/api/v1/reports/expenses/summary?month=${month}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      month,
      currency: "INR",
      total_claim_count: 5,
      total_claimed_amount: 172.8,
      paid_claim_count: 1,
      paid_amount: 56.78,
    });
    expect(response.body.data.by_status.map((row: { status: string; claim_count: number; total_amount: number }) => [row.status, row.claim_count, row.total_amount])).toEqual([
      ["DRAFT", 1, 12.34], ["SUBMITTED", 1, 23.45], ["APPROVED", 1, 34.56], ["REJECTED", 1, 45.67], ["PAID", 1, 56.78],
    ]);
    expect(response.body.data.by_category.map((row: { category: string; claim_count: number; total_amount: number }) => [row.category, row.claim_count, row.total_amount])).toEqual([
      ["TRAVEL", 1, 12.34], ["MEALS", 1, 23.45], ["EQUIPMENT", 1, 34.56], ["SOFTWARE", 1, 45.67], ["OTHER", 1, 56.78],
    ]);
    for (const value of [response.body.data.total_claimed_amount, response.body.data.paid_amount, ...response.body.data.by_status.map((row: { total_amount: number }) => row.total_amount)]) {
      expect(typeof value).toBe("number");
    }
  });
});

describe("Transactional audit trail", () => {
  it("audits department, employee, onboarding, activation, document, and salary actions", async () => {
    const department = await request(app).post("/api/v1/departments").send({ name: `Audit Dept ${randomUUID()}` });
    expect(department.status).toBe(201);
    const employee = await createEmployee("ONBOARDING");
    const employeeId = employee.id;
    expect((await request(app).patch(`/api/v1/employees/${employeeId}`).send({ designation: "Updated Engineer" })).status).toBe(200);

    const idProof = await createStoredDocument(employeeId, "ID_PROOF", "PENDING");
    const offer = await createStoredDocument(employeeId, "OFFER_LETTER", "PENDING");
    const onboardingTaskIds = await completeOnboarding(employeeId);
    expect((await verifyDocument(idProof.id, employeeId)).status).toBe(200);
    expect((await verifyDocument(offer.id, employeeId)).status).toBe(200);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employeeId } })).status).toBe("ACTIVE");
    const uploaded = await uploadOtherDocument(employeeId);
    expect(uploaded.status).toBe(201);
    const rejected = await request(app).patch(`/api/v1/documents/${uploaded.body.data.id}`).send({ status: "REJECTED", verified_by: approverId });
    expect(rejected.status).toBe(200);

    const salaryInput = {
      base: 100000, hra: 20000, special_allowance: 10000, pf_deduction: 5000, tax_deduction: 5000,
      effective_from: currentBusinessDate(),
    };
    const assigned = await request(app).post(`/api/v1/employees/${employeeId}/salary`).send(salaryInput);
    expect(assigned.status).toBe(201);
    const revised = await request(app).post(`/api/v1/employees/${employeeId}/salary`).send({ ...salaryInput, effective_from: shiftDate(currentBusinessDate(), 1) });
    expect(revised.status).toBe(201);

    const deletionCandidate = await createEmployee("ONBOARDING");
    expect((await request(app).delete(`/api/v1/employees/${deletionCandidate.id}`)).status).toBe(204);

    const audits = await prisma.auditLog.findMany({
      where: { entityId: { in: [department.body.data.id, employeeId, idProof.id, offer.id, uploaded.body.data.id, assigned.body.data.id, revised.body.data.id, deletionCandidate.id, ...onboardingTaskIds] } },
      orderBy: { timestamp: "asc" },
    });
    const actions = audits.map((audit) => audit.action);
    expect(actions).toContain("DEPARTMENT_CREATED");
    expect(actions).toContain("EMPLOYEE_CREATED");
    expect(actions).toContain("EMPLOYEE_UPDATED");
    expect(actions).toContain("EMPLOYEE_DELETED");
    expect(actions).toContain("ONBOARDING_TASK_UPDATED");
    expect(actions).toContain("EMPLOYEE_ACTIVATED");
    expect(actions).toContain("DOCUMENT_UPLOADED");
    expect(actions).toContain("DOCUMENT_VERIFIED");
    expect(actions).toContain("DOCUMENT_REJECTED");
    expect(actions).toContain("SALARY_ASSIGNED");
    expect(actions).toContain("SALARY_REVISED");
    expect(audits.every((audit) => audit.id.startsWith("aud_"))).toBe(true);
    expect(audits.find((audit) => audit.action === "DOCUMENT_VERIFIED")?.actorId).toBe(employeeId);
    expect(audits.find((audit) => audit.action === "DOCUMENT_REJECTED")?.actorId).toBe(approverId);
    expect(audits.find((audit) => audit.action === "EMPLOYEE_CREATED")?.actorId).toBeNull();
    const documentUploadAudit = audits.find((audit) => audit.action === "DOCUMENT_UPLOADED");
    expect(documentUploadAudit?.detailsJson).not.toContain("storagePath");
    expect(documentUploadAudit?.detailsJson).not.toContain("audit.pdf");
  });

  it("audits expense create, update, delete, submit, approve, reject, and payment; failed actions add no success event", async () => {
    const employee = await createEmployee("ACTIVE");
    const created = await createExpense(employee.id);
    expect((await request(app).patch(`/api/v1/expenses/${created.id}`).send({ description: "Edited audit expense" })).status).toBe(200);
    const deleted = await createExpense(employee.id, { category: "MEALS" });
    expect((await request(app).delete(`/api/v1/expenses/${deleted.id}`)).status).toBe(204);

    const paid = await createExpense(employee.id, { category: "EQUIPMENT" });
    expect((await request(app).post(`/api/v1/expenses/${paid.id}/submit`).send({})).status).toBe(200);
    expect((await request(app).post(`/api/v1/expenses/${paid.id}/approve`).send({ approver_id: approverId })).status).toBe(200);
    const payments = await Promise.all(Array.from({ length: 3 }, () => request(app).post(`/api/v1/expenses/${paid.id}/pay`).send({})));
    expect(payments.map((response) => response.status).sort()).toEqual([200, 409, 409]);

    const rejected = await createExpense(employee.id, { category: "SOFTWARE" });
    expect((await request(app).post(`/api/v1/expenses/${rejected.id}/submit`).send({})).status).toBe(200);
    expect((await request(app).post(`/api/v1/expenses/${rejected.id}/reject`).send({ approver_id: approverId, rejection_reason: "Unsupported expense" })).status).toBe(200);

    const failedSubmission = await createExpense(employee.id, { amount: 6000, category: "OTHER" });
    const beforeFailed = await prisma.auditLog.count({ where: { entityId: failedSubmission.id, action: "EXPENSE_SUBMITTED" } });
    const failed = await request(app).post(`/api/v1/expenses/${failedSubmission.id}/submit`).send({});
    expect(failed.status).toBe(422);
    expect(await prisma.auditLog.count({ where: { entityId: failedSubmission.id, action: "EXPENSE_SUBMITTED" } })).toBe(beforeFailed);
    const badPayment = await request(app).post(`/api/v1/expenses/${failedSubmission.id}/pay`).send({});
    expect(badPayment.status).toBe(409);
    expect(await prisma.auditLog.count({ where: { entityId: failedSubmission.id, action: "EXPENSE_PAID" } })).toBe(0);

    const allExpenseAudits = await prisma.auditLog.findMany({ where: { entityId: { in: [created.id, deleted.id, paid.id, rejected.id, failedSubmission.id] } } });
    const actions = allExpenseAudits.map((audit) => audit.action);
    for (const action of ["EXPENSE_CREATED", "EXPENSE_UPDATED", "EXPENSE_DELETED", "EXPENSE_SUBMITTED", "EXPENSE_APPROVED", "EXPENSE_REJECTED", "EXPENSE_PAID"]) {
      expect(actions).toContain(action);
    }
    expect(allExpenseAudits.filter((audit) => audit.entityId === paid.id && audit.action === "EXPENSE_PAID")).toHaveLength(1);
    expect(allExpenseAudits.find((audit) => audit.entityId === paid.id && audit.action === "EXPENSE_APPROVED")?.actorId).toBe(approverId);
    expect(allExpenseAudits.find((audit) => audit.entityId === paid.id && audit.action === "EXPENSE_PAID")?.actorId).toBeNull();
  });

  it("audits resignation creation, withdrawal, clearance updates, and employee exit", async () => {
    const employee = await createEmployee("ACTIVE");
    await createStoredDocument(employee.id, "RESIGNATION_LETTER");
    const first = await request(app).post(`/api/v1/employees/${employee.id}/resignation`).send({
      resignation_date: currentBusinessDate(), last_working_date: shiftDate(currentBusinessDate(), 30),
    });
    expect(first.status).toBe(201);
    const firstId = first.body.data.id as string;
    const clearance = await request(app).patch(`/api/v1/resignations/${firstId}/clearance/ASSET_RETURN`).send({ status: "COMPLETED" });
    expect(clearance.status).toBe(200);
    expect((await request(app).post(`/api/v1/resignations/${firstId}/withdraw`).send({})).status).toBe(200);

    await createStoredDocument(employee.id, "RESIGNATION_LETTER");
    const second = await request(app).post(`/api/v1/employees/${employee.id}/resignation`).send({
      resignation_date: currentBusinessDate(), last_working_date: shiftDate(currentBusinessDate(), 30),
    });
    expect(second.status).toBe(201);
    const secondId = second.body.data.id as string;
    for (const code of ["ASSET_RETURN", "KNOWLEDGE_TRANSFER", "EXIT_INTERVIEW", "FINAL_SETTLEMENT"]) {
      expect((await request(app).patch(`/api/v1/resignations/${secondId}/clearance/${code}`).send({ status: "COMPLETED" })).status).toBe(200);
    }
    expect((await request(app).post(`/api/v1/resignations/${secondId}/exit`).send({})).status).toBe(200);

    const audits = await prisma.auditLog.findMany({
      where: {
        OR: [
          { entityId: { in: [firstId, secondId, employee.id] } },
          { entityType: "EXIT_CLEARANCE", action: "EXIT_CLEARANCE_UPDATED" },
        ],
      },
    });
    expect(audits.map((audit) => audit.action)).toEqual(expect.arrayContaining([
      "RESIGNATION_CREATED", "RESIGNATION_WITHDRAWN", "EXIT_CLEARANCE_UPDATED", "EMPLOYEE_EXITED",
    ]));
    expect(audits.every((audit) => audit.id.startsWith("aud_"))).toBe(true);
    expect(audits.find((audit) => audit.action === "EMPLOYEE_EXITED")?.actorId).toBeNull();
  });
});
