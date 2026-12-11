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

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function employeeBody(employmentType: "FULL_TIME" | "INTERN" = "FULL_TIME") {
  return {
    first_name: "Lifecycle",
    last_name: "Tester",
    email: `${randomUUID()}@example.test`,
    phone: "+91-9876543210",
    department_id: departmentId,
    designation: "Engineer",
    date_of_joining: "2025-01-01",
    employment_type: employmentType,
  };
}

async function createEmployee(employmentType: "FULL_TIME" | "INTERN" = "FULL_TIME", status: "ONBOARDING" | "ACTIVE" | "RESIGNED" = "ACTIVE") {
  const response = await request(app).post("/api/v1/employees").send(employeeBody(employmentType));
  expect(response.status).toBe(201);
  if (status !== "ONBOARDING") {
    await prisma.employee.update({ where: { id: response.body.data.id }, data: { status } });
  }
  return response.body.data as { id: string };
}

async function addResignationLetter(employeeId: string, status: "PENDING" | "VERIFIED" | "REJECTED" = "VERIFIED") {
  return prisma.document.create({
    data: {
      id: createId("doc_"),
      employeeId,
      type: "RESIGNATION_LETTER",
      fileName: "resignation-letter.pdf",
      storagePath: `${randomUUID()}.pdf`,
      mimeType: "application/pdf",
      fileSize: 20,
      status,
      verifiedById: status === "VERIFIED" ? approverId : null,
      verifiedAt: status === "VERIFIED" ? new Date() : null,
    },
  });
}

async function createResignation(employeeId: string, days = 30, resignationDate = currentBusinessDate()) {
  return request(app).post(`/api/v1/employees/${employeeId}/resignation`).send({
    resignation_date: resignationDate,
    last_working_date: shiftDate(resignationDate, days),
  });
}

const codes = ["ASSET_RETURN", "KNOWLEDGE_TRANSFER", "EXIT_INTERVIEW", "FINAL_SETTLEMENT"] as const;

async function completeClearance(resignationId: string, code: typeof codes[number]) {
  return request(app).patch(`/api/v1/resignations/${resignationId}/clearance/${code}`).send({ status: "COMPLETED" });
}

const pdf = Buffer.from("%PDF-1.7\nTest file");

async function uploadDocument(employeeId: string, type: string) {
  return request(app).post(`/api/v1/employees/${employeeId}/documents`)
    .field("doc_type", type)
    .attach("file", pdf, { filename: `${type.toLowerCase()}.pdf`, contentType: "application/pdf" });
}

async function verifyDocument(documentId: string, employeeId: string) {
  return request(app).patch(`/api/v1/documents/${documentId}`).send({ status: "VERIFIED", verified_by: employeeId });
}

beforeAll(async () => {
  const department = await request(app).post("/api/v1/departments").send({ name: `Resignation ${randomUUID()}` });
  expect(department.status).toBe(201);
  departmentId = department.body.data.id;
  approverId = (await createEmployee()).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Resignation creation", () => {
  it("creates one pending resignation with four pending clearance tasks and keeps the employee active", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const response = await createResignation(employee.id);
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      id: expect.stringMatching(/^res_/), employee_id: employee.id, status: "CLEARANCE_PENDING",
      resignation_date: currentBusinessDate(), last_working_date: shiftDate(currentBusinessDate(), 30),
      resignation_letter_id: expect.stringMatching(/^doc_/), exited_at: null,
    });
    expect(response.body.data.clearance.map((task: { code: string; status: string; id: string }) => [task.code, task.status, task.id.startsWith("clr_")])).toEqual(
      codes.map((code) => [code, "PENDING", true]),
    );
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).status).toBe("ACTIVE");
  });

  it("requires an active, existing employee and rejects a second active resignation", async () => {
    const onboarding = await createEmployee("FULL_TIME", "ONBOARDING");
    const notActive = await createResignation(onboarding.id);
    expect(notActive.status).toBe(409);
    expect(notActive.body.error.code).toBe("EMPLOYEE_NOT_ACTIVE");

    const resigned = await createEmployee("FULL_TIME", "RESIGNED");
    const alreadyResigned = await createResignation(resigned.id);
    expect(alreadyResigned.status).toBe(409);
    expect(alreadyResigned.body.error.code).toBe("EMPLOYEE_NOT_ACTIVE");

    const unknown = await createResignation("emp_missing");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("RESOURCE_NOT_FOUND");

    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    expect((await createResignation(employee.id)).status).toBe(201);
    const duplicate = await createResignation(employee.id);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("RESIGNATION_EXISTS");
  });

  it("serializes concurrent resignation creation", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const responses = await Promise.all([createResignation(employee.id), createResignation(employee.id)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(responses.find((response) => response.status === 409)?.body.error.code).toBe("RESIGNATION_EXISTS");
    expect(await prisma.resignation.count({ where: { employeeId: employee.id, status: "CLEARANCE_PENDING" } })).toBe(1);
  });

  it("enforces 30-day regular and 15-day intern notice periods by calendar days", async () => {
    const regular = await createEmployee("FULL_TIME");
    await addResignationLetter(regular.id);
    const tooShortRegular = await createResignation(regular.id, 29);
    expect(tooShortRegular.status).toBe(422);
    expect(tooShortRegular.body.error.code).toBe("NOTICE_PERIOD_SHORT");
    expect((await createResignation(regular.id, 30)).status).toBe(201);

    const intern = await createEmployee("INTERN");
    await addResignationLetter(intern.id);
    const tooShortIntern = await createResignation(intern.id, 14);
    expect(tooShortIntern.status).toBe(422);
    expect(tooShortIntern.body.error.code).toBe("NOTICE_PERIOD_SHORT");
    expect((await createResignation(intern.id, 15)).status).toBe(201);
  });

  it("validates calendar dates and date ordering", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    for (const body of [
      { resignation_date: "2025-02-29", last_working_date: "2025-03-31" },
      { resignation_date: currentBusinessDate(), last_working_date: "2026-13-40" },
    ]) {
      const response = await request(app).post(`/api/v1/employees/${employee.id}/resignation`).send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
    const reversedDates = await request(app).post(`/api/v1/employees/${employee.id}/resignation`)
      .send({ resignation_date: "2026-06-15", last_working_date: "2026-06-14" });
    expect(reversedDates.status).toBe(422);
    expect(reversedDates.body.error.code).toBe("NOTICE_PERIOD_SHORT");
  });

  it("requires a verified same-employee resignation letter", async () => {
    const pending = await createEmployee();
    await addResignationLetter(pending.id, "PENDING");
    const pendingResult = await createResignation(pending.id);
    expect(pendingResult.status).toBe(422);
    expect(pendingResult.body.error.code).toBe("RESIGNATION_LETTER_REQUIRED");

    const rejected = await createEmployee();
    await addResignationLetter(rejected.id, "REJECTED");
    const rejectedResult = await createResignation(rejected.id);
    expect(rejectedResult.status).toBe(422);
    expect(rejectedResult.body.error.code).toBe("RESIGNATION_LETTER_REQUIRED");

    const foreign = await createEmployee();
    const other = await createEmployee();
    await addResignationLetter(other.id);
    const foreignResult = await createResignation(foreign.id);
    expect(foreignResult.status).toBe(422);
    expect(foreignResult.body.error.code).toBe("RESIGNATION_LETTER_REQUIRED");
  });
});

describe("Clearance, withdrawal, and exit", () => {
  it("updates clearance, does not auto-exit, and requires all four items for exit", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const created = await createResignation(employee.id);
    const resignationId = created.body.data.id as string;

    const unknownCode = await request(app).patch(`/api/v1/resignations/${resignationId}/clearance/UNKNOWN`).send({ status: "COMPLETED" });
    expect(unknownCode.status).toBe(404);
    const unknownResignation = await request(app).patch("/api/v1/resignations/res_missing/clearance/ASSET_RETURN").send({ status: "COMPLETED" });
    expect(unknownResignation.status).toBe(404);

    for (const code of codes.slice(0, 3)) {
      expect((await completeClearance(resignationId, code)).status).toBe(200);
    }
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).status).toBe("ACTIVE");
    const notReady = await request(app).post(`/api/v1/resignations/${resignationId}/exit`).send({});
    expect(notReady.status).toBe(409);
    expect(notReady.body.error.code).toBe("EXIT_NOT_READY");
    await expect(prisma.resignation.update({
      where: { id: resignationId },
      data: { status: "EXITED", exitedAt: new Date() },
    })).rejects.toThrow();

    const last = await completeClearance(resignationId, codes[3]);
    expect(last.status).toBe(200);
    expect(last.body.data.clearance.every((task: { status: string }) => task.status === "COMPLETED")).toBe(true);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).status).toBe("ACTIVE");
  });

  it("exits only after clearance and atomically resigns the employee", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const created = await createResignation(employee.id);
    const resignationId = created.body.data.id as string;
    for (const code of codes) await completeClearance(resignationId, code);

    const exited = await request(app).post(`/api/v1/resignations/${resignationId}/exit`).send({});
    expect(exited.status).toBe(200);
    expect(exited.body.data).toMatchObject({ status: "EXITED", exited_at: expect.stringMatching(/Z$/) });
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).status).toBe("RESIGNED");
    const repeated = await request(app).post(`/api/v1/resignations/${resignationId}/exit`).send({});
    expect(repeated.status).toBe(409);
    expect((await request(app).patch(`/api/v1/resignations/${resignationId}/clearance/${codes[0]}`).send({ status: "PENDING" })).status).toBe(409);
  });

  it("withdraws without changing employee status and permits a later resignation", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const first = await createResignation(employee.id);
    const id = first.body.data.id as string;
    const withdrawn = await request(app).post(`/api/v1/resignations/${id}/withdraw`).send({});
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.data.status).toBe("WITHDRAWN");
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).status).toBe("ACTIVE");
    expect((await request(app).patch(`/api/v1/resignations/${id}/clearance/${codes[0]}`).send({ status: "COMPLETED" })).status).toBe(409);
    expect((await request(app).post(`/api/v1/resignations/${id}/withdraw`).send({})).status).toBe(409);

    const second = await createResignation(employee.id);
    expect(second.status).toBe(201);
    const retrieved = await request(app).get(`/api/v1/employees/${employee.id}/resignation`);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body.data.id).toBe(second.body.data.id);
  });

  it("returns the latest historical resignation when there is no active resignation", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const created = await createResignation(employee.id);
    await request(app).post(`/api/v1/resignations/${created.body.data.id}/withdraw`).send({});
    const retrieved = await request(app).get(`/api/v1/employees/${employee.id}/resignation`);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body.data.status).toBe("WITHDRAWN");
    expect(retrieved.body.data.clearance).toHaveLength(4);
    expect((await request(app).get("/api/v1/employees/emp_missing/resignation")).status).toBe(404);
    const employeeWithout = await createEmployee();
    expect((await request(app).get(`/api/v1/employees/${employeeWithout.id}/resignation`)).status).toBe(404);
  });

  it("allows only one concurrent withdrawal or exit action", async () => {
    const employee = await createEmployee();
    await addResignationLetter(employee.id);
    const created = await createResignation(employee.id);
    const id = created.body.data.id as string;
    for (const code of codes) await completeClearance(id, code);
    const responses = await Promise.all([
      request(app).post(`/api/v1/resignations/${id}/withdraw`).send({}),
      request(app).post(`/api/v1/resignations/${id}/exit`).send({}),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const state = await prisma.resignation.findUniqueOrThrow({ where: { id } });
    const employeeState = await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } });
    if (state.status === "WITHDRAWN") expect(employeeState.status).toBe("ACTIVE");
    if (state.status === "EXITED") expect(employeeState.status).toBe("RESIGNED");
  });
});

describe("Complete employee lifecycle integration", () => {
  it("activates, submits an expense, exits, and settles existing financial records", async () => {
    const createdEmployee = await request(app).post("/api/v1/employees").send(employeeBody());
    expect(createdEmployee.status).toBe(201);
    const employeeId = createdEmployee.body.data.id as string;

    const idProof = await uploadDocument(employeeId, "ID_PROOF");
    const offerLetter = await uploadDocument(employeeId, "OFFER_LETTER");
    expect(idProof.status).toBe(201);
    expect(offerLetter.status).toBe(201);
    const onboardingCodes = ["ID_VERIFICATION", "OFFER_LETTER_SIGNED", "BANK_DETAILS", "TAX_FORMS", "ASSET_ALLOCATION", "INDUCTION"];
    for (const code of onboardingCodes) {
      const updated = await request(app).patch(`/api/v1/employees/${employeeId}/onboarding/tasks/${code}`).send({ status: "COMPLETED" });
      expect(updated.status).toBe(200);
    }
    expect((await verifyDocument(idProof.body.data.id, employeeId)).status).toBe(200);
    expect((await verifyDocument(offerLetter.body.data.id, employeeId)).status).toBe(200);
    expect((await request(app).get(`/api/v1/employees/${employeeId}`)).body.data.status).toBe("ACTIVE");

    const salary = await request(app).post(`/api/v1/employees/${employeeId}/salary`).send({
      base: 100000, hra: 20000, special_allowance: 10000, pf_deduction: 5000, tax_deduction: 5000,
      effective_from: currentBusinessDate(),
    });
    expect(salary.status).toBe(201);

    const expense = await request(app).post(`/api/v1/employees/${employeeId}/expenses`).send({
      category: "TRAVEL", amount: 3500, currency: "INR", expense_date: currentBusinessDate(), description: "Customer site visit",
    });
    expect(expense.status).toBe(201);
    const expenseId = expense.body.data.id as string;
    expect((await request(app).post(`/api/v1/expenses/${expenseId}/submit`).send({})).status).toBe(200);
    const expenseToReject = await request(app).post(`/api/v1/employees/${employeeId}/expenses`).send({
      category: "MEALS", amount: 250, currency: "INR", expense_date: currentBusinessDate(), description: "Meal during onsite visit",
    });
    expect(expenseToReject.status).toBe(201);
    expect((await request(app).post(`/api/v1/expenses/${expenseToReject.body.data.id}/submit`).send({})).status).toBe(200);
    const draftToBlock = await request(app).post(`/api/v1/employees/${employeeId}/expenses`).send({
      category: "OTHER", amount: 25, currency: "INR", expense_date: currentBusinessDate(), description: "Unsubmitted final expense",
    });
    expect(draftToBlock.status).toBe(201);

    const resignationLetter = await uploadDocument(employeeId, "RESIGNATION_LETTER");
    expect(resignationLetter.status).toBe(201);
    expect((await verifyDocument(resignationLetter.body.data.id, employeeId)).status).toBe(200);
    const resignation = await createResignation(employeeId, 30);
    expect(resignation.status).toBe(201);
    const resignationId = resignation.body.data.id as string;
    for (const code of codes) expect((await completeClearance(resignationId, code)).status).toBe(200);

    const exit = await request(app).post(`/api/v1/resignations/${resignationId}/exit`).send({});
    expect(exit.status).toBe(200);
    expect((await request(app).get(`/api/v1/employees/${employeeId}`)).body.data.status).toBe("RESIGNED");

    const patch = await request(app).patch(`/api/v1/employees/${employeeId}`).send({ designation: "Former Engineer" });
    expect(patch.status).toBe(409);
    expect((await request(app).delete(`/api/v1/employees/${employeeId}`)).status).toBe(409);
    const salaryAfterExit = await request(app).post(`/api/v1/employees/${employeeId}/salary`).send({
      base: 100000, hra: 20000, special_allowance: 10000, pf_deduction: 5000, tax_deduction: 5000,
      effective_from: currentBusinessDate(),
    });
    expect(salaryAfterExit.status).toBe(409);
    expect(salaryAfterExit.body.error.code).toBe("EMPLOYEE_INACTIVE");
    const expenseAfterExit = await request(app).post(`/api/v1/employees/${employeeId}/expenses`).send({
      category: "MEALS", amount: 50, expense_date: currentBusinessDate(), description: "After exit claim",
    });
    expect(expenseAfterExit.status).toBe(409);
    expect(expenseAfterExit.body.error.code).toBe("EMPLOYEE_INACTIVE");
    const blockedDraftSubmission = await request(app).post(`/api/v1/expenses/${draftToBlock.body.data.id}/submit`).send({});
    expect(blockedDraftSubmission.status).toBe(409);
    expect(blockedDraftSubmission.body.error.code).toBe("EMPLOYEE_INACTIVE");

    const approved = await request(app).post(`/api/v1/expenses/${expenseId}/approve`).send({ approver_id: approverId });
    expect(approved.status).toBe(200);
    const rejected = await request(app).post(`/api/v1/expenses/${expenseToReject.body.data.id}/reject`).send({
      approver_id: approverId,
      rejection_reason: "Outside approved policy",
    });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe("REJECTED");
    const paid = await request(app).post(`/api/v1/expenses/${expenseId}/pay`).send({});
    expect(paid.status).toBe(200);
    const paidAt = paid.body.data.paid_at as string;
    const duplicatePay = await request(app).post(`/api/v1/expenses/${expenseId}/pay`).send({});
    expect(duplicatePay.status).toBe(409);
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: expenseId } })).paidAt?.toISOString()).toBe(paidAt);

    const salaryHistory = await request(app).get(`/api/v1/employees/${employeeId}/salary/history`);
    expect(salaryHistory.status).toBe(200);
    expect(salaryHistory.body.meta.total).toBe(1);
    const expenseAfter = await request(app).get(`/api/v1/expenses/${expenseId}`);
    expect(expenseAfter.status).toBe(200);
    expect(expenseAfter.body.data.status).toBe("PAID");
  });
});
