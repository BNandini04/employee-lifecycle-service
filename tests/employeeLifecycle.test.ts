import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma";
import { createApp } from "../src/app";

const app = createApp();
let departmentId: string;

function newEmployeeBody(overrides: Record<string, unknown> = {}) {
  return {
    first_name: "Asha",
    last_name: "Patel",
    email: `${randomUUID()}@example.test`,
    phone: "+91-9876543210",
    department_id: departmentId,
    designation: "Engineer",
    date_of_joining: "2026-01-15",
    employment_type: "FULL_TIME",
    ...overrides,
  };
}

async function createEmployee(overrides: Record<string, unknown> = {}) {
  const response = await request(app).post("/api/v1/employees").send(newEmployeeBody(overrides));
  expect(response.status).toBe(201);
  return response.body.data as {
    id: string;
    employee_code: string;
    email: string;
    status: string;
  };
}

function employeeCodeNumber(code: string): number {
  return Number(code.slice(4));
}

beforeAll(async () => {
  const response = await request(app).post("/api/v1/departments").send({ name: "Engineering" });
  expect(response.status).toBe(201);
  departmentId = response.body.data.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Department APIs", () => {
  it("creates and lists departments with pagination metadata", async () => {
    const before = await request(app).get("/api/v1/departments");
    const previousTotal = before.body.meta.total as number;
    const create = await request(app).post("/api/v1/departments").send({ name: "People" });

    expect(create.status).toBe(201);
    expect(create.body.data.id).toMatch(/^dep_/);

    const duplicate = await request(app).post("/api/v1/departments").send({ name: "people" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_DEPARTMENT");

    const list = await request(app).get("/api/v1/departments?page=1&page_size=1");
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta).toEqual({ page: 1, page_size: 1, total: previousTotal + 1 });
  });
});

describe("Employee APIs", () => {
  it("creates employees with sequential codes and all six pending onboarding tasks", async () => {
    const employee = await createEmployee();

    expect(employee.employee_code).toMatch(/^EMP-\d{4,}$/);
    expect(employee.status).toBe("ONBOARDING");
    expect(employee.id).toMatch(/^emp_/);

    const tasks = await request(app).get(`/api/v1/employees/${employee.id}/onboarding`);
    expect(tasks.status).toBe(200);
    expect(tasks.body.data.map((task: { code: string; status: string }) => [task.code, task.status])).toEqual([
      ["ID_VERIFICATION", "PENDING"],
      ["OFFER_LETTER_SIGNED", "PENDING"],
      ["BANK_DETAILS", "PENDING"],
      ["TAX_FORMS", "PENDING"],
      ["ASSET_ALLOCATION", "PENDING"],
      ["INDUCTION", "PENDING"],
    ]);
  });

  it("allocates distinct sequential codes for concurrent employee creation", async () => {
    const previous = await prisma.employee.findFirst({ orderBy: { employeeCode: "desc" } });
    const expectedStart = previous ? employeeCodeNumber(previous.employeeCode) + 1 : 1;
    const [first, second] = await Promise.all([
      request(app).post("/api/v1/employees").send(newEmployeeBody()),
      request(app).post("/api/v1/employees").send(newEmployeeBody()),
    ]);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect([employeeCodeNumber(first.body.data.employee_code), employeeCodeNumber(second.body.data.employee_code)].sort((a: number, b: number) => a - b)).toEqual([
      expectedStart,
      expectedStart + 1,
    ]);
  });

  it("rejects case-insensitive duplicate emails and invalid references", async () => {
    const email = `${randomUUID()}@example.test`;
    const first = await request(app).post("/api/v1/employees").send(newEmployeeBody({ email }));
    expect(first.status).toBe(201);

    const duplicate = await request(app).post("/api/v1/employees").send(newEmployeeBody({ email: email.toUpperCase() }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_EMAIL");

    const invalidDepartment = await request(app)
      .post("/api/v1/employees")
      .send(newEmployeeBody({ department_id: "dep_missing" }));
    expect(invalidDepartment.status).toBe(400);
    expect(invalidDepartment.body.error.code).toBe("VALIDATION_ERROR");

    const invalidManager = await request(app)
      .post("/api/v1/employees")
      .send(newEmployeeBody({ manager_id: "emp_missing" }));
    expect(invalidManager.status).toBe(400);
    expect(invalidManager.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects invalid calendar dates and read-only patch fields", async () => {
    const invalidDate = await request(app)
      .post("/api/v1/employees")
      .send(newEmployeeBody({ date_of_joining: "2025-02-29" }));
    expect(invalidDate.status).toBe(400);

    const employee = await createEmployee();
    for (const body of [
      { status: "ACTIVE" },
      { employee_code: "EMP-9999" },
      { date_of_joining: "2026-01-20" },
    ]) {
      const response = await request(app).patch(`/api/v1/employees/${employee.id}`).send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }

    const updated = await request(app)
      .patch(`/api/v1/employees/${employee.id}`)
      .send({ designation: "Senior Engineer" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.designation).toBe("Senior Engineer");
  });

  it("supports pagination, status, department, and case-insensitive substring filters", async () => {
    const employee = await createEmployee({ first_name: "MiXeDCase", last_name: "Searchable" });
    const search = await request(app).get("/api/v1/employees?q=mixedcase&page=1&page_size=1");
    expect(search.status).toBe(200);
    expect(search.body.data.some((item: { id: string }) => item.id === employee.id)).toBe(true);
    expect(search.body.meta.page_size).toBe(1);

    const filtered = await request(app).get(`/api/v1/employees?status=ONBOARDING&department_id=${departmentId}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.every((item: { status: string; department_id: string }) =>
      item.status === "ONBOARDING" && item.department_id === departmentId,
    )).toBe(true);
  });

  it("does not reuse an employee code after soft deletion and removes onboarding data", async () => {
    const employee = await createEmployee();
    const codeNumber = employeeCodeNumber(employee.employee_code);

    await prisma.document.create({
      data: {
        id: `doc_${randomUUID()}`,
        employeeId: employee.id,
        type: "OTHER",
        fileName: "onboarding.txt",
        storagePath: "uploads/onboarding.txt",
        mimeType: "text/plain",
        fileSize: 12,
      },
    });

    const deleted = await request(app).delete(`/api/v1/employees/${employee.id}`);
    expect(deleted.status).toBe(204);
    expect(await prisma.onboardingTask.count({ where: { employeeId: employee.id } })).toBe(0);
    expect(await prisma.document.count({ where: { employeeId: employee.id } })).toBe(0);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } })).deletedAt).not.toBeNull();
    expect((await request(app).get(`/api/v1/employees/${employee.id}`)).status).toBe(404);

    const nextEmployee = await createEmployee();
    expect(employeeCodeNumber(nextEmployee.employee_code)).toBe(codeNumber + 1);
  });

  it("rejects deletion unless an employee is still onboarding", async () => {
    const employee = await createEmployee();
    const activation = await prisma.employee.update({
      where: { id: employee.id },
      data: { status: "ACTIVE" },
    });
    expect(activation.status).toBe("ACTIVE");

    const response = await request(app).delete(`/api/v1/employees/${employee.id}`);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("DELETE_NOT_ALLOWED");
  });

  it("rejects updates after resignation and hides soft-deleted employees from lists", async () => {
    const resigned = await createEmployee();
    await prisma.employee.update({ where: { id: resigned.id }, data: { status: "RESIGNED" } });
    const update = await request(app).patch(`/api/v1/employees/${resigned.id}`).send({ phone: "123" });
    expect(update.status).toBe(409);
    expect(update.body.error.code).toBe("EMPLOYEE_INACTIVE");

    const onboarding = await createEmployee();
    await request(app).delete(`/api/v1/employees/${onboarding.id}`).expect(204);
    const list = await request(app).get("/api/v1/employees");
    expect(list.body.data.some((item: { id: string }) => item.id === onboarding.id)).toBe(false);
  });
});

describe("Onboarding activation", () => {
  it("re-evaluates task updates but activates only after all tasks and required verified documents", async () => {
    const employee = await createEmployee();
    const codes = [
      "ID_VERIFICATION",
      "OFFER_LETTER_SIGNED",
      "BANK_DETAILS",
      "TAX_FORMS",
      "ASSET_ALLOCATION",
      "INDUCTION",
    ];

    for (const code of codes) {
      const updated = await request(app)
        .patch(`/api/v1/employees/${employee.id}/onboarding/tasks/${code}`)
        .send({ status: "COMPLETED" });
      expect(updated.status).toBe(200);
    }

    let current = await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } });
    expect(current.status).toBe("ONBOARDING");

    await prisma.document.createMany({
      data: ["ID_PROOF", "OFFER_LETTER"].map((type) => ({
        id: `doc_${randomUUID()}`,
        employeeId: employee.id,
        type,
        fileName: `${type.toLowerCase()}.pdf`,
        storagePath: `uploads/${type.toLowerCase()}.pdf`,
        mimeType: "application/pdf",
        fileSize: 100,
        status: "VERIFIED" as const,
        verifiedAt: new Date(),
      })),
    });

    const reevaluate = await request(app)
      .patch(`/api/v1/employees/${employee.id}/onboarding/tasks/INDUCTION`)
      .send({ status: "COMPLETED" });
    expect(reevaluate.status).toBe(200);
    current = await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } });
    expect(current.status).toBe("ACTIVE");

    const pendingAgain = await request(app)
      .patch(`/api/v1/employees/${employee.id}/onboarding/tasks/INDUCTION`)
      .send({ status: "PENDING" });
    expect(pendingAgain.status).toBe(200);
    current = await prisma.employee.findUniqueOrThrow({ where: { id: employee.id } });
    expect(current.status).toBe("ACTIVE");
  });
});
