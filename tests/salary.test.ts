import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma";
import { createApp } from "../src/app";
import { currentBusinessDate, previousCalendarDate } from "../src/utils/dates";

const app = createApp();
let departmentId: string;

function salaryBody(overrides: Record<string, unknown> = {}) {
  return {
    base: 1000.01,
    hra: 200.25,
    special_allowance: 50.74,
    pf_deduction: 100,
    tax_deduction: 50,
    effective_from: "2026-01-15",
    ...overrides,
  };
}

async function createEmployee(joiningDate = "2000-01-01", status?: "ACTIVE" | "RESIGNED") {
  const response = await request(app).post("/api/v1/employees").send({
    first_name: "Salary",
    last_name: "Tester",
    email: `${randomUUID()}@example.test`,
    phone: "+91-9876543210",
    department_id: departmentId,
    designation: "Engineer",
    date_of_joining: joiningDate,
    employment_type: "FULL_TIME",
  });
  expect(response.status).toBe(201);

  if (status) {
    await prisma.employee.update({ where: { id: response.body.data.id }, data: { status } });
  }
  return response.body.data as { id: string; employee_code: string };
}

async function assignSalary(employeeId: string, body = salaryBody()) {
  return request(app).post(`/api/v1/employees/${employeeId}/salary`).send(body);
}

function addDays(dateString: string, days: number) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

beforeAll(async () => {
  const response = await request(app)
    .post("/api/v1/departments")
    .send({ name: `Salary ${randomUUID()}` });
  expect(response.status).toBe(201);
  departmentId = response.body.data.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Salary assignment", () => {
  it("calculates salary in paise and returns INR JSON numbers", async () => {
    const employee = await createEmployee();
    const response = await assignSalary(employee.id);

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      id: expect.stringMatching(/^sal_/),
      employee_id: employee.id,
      base: 1000.01,
      hra: 200.25,
      special_allowance: 50.74,
      pf_deduction: 100,
      tax_deduction: 50,
      gross: 1251,
      net: 1101,
      gross_salary: 1251,
      net_salary: 1101,
      annual_ctc: 15012,
      currency: "INR",
      effective_from: "2026-01-15",
      effective_to: null,
    });
    for (const key of ["base", "gross", "net", "gross_salary", "net_salary", "annual_ctc"]) {
      expect(typeof response.body.data[key]).toBe("number");
    }

    const stored = await prisma.salary.findUniqueOrThrow({ where: { id: response.body.data.id } });
    expect(stored).toMatchObject({
      base: 100001,
      hra: 20025,
      specialAllowance: 5074,
      pfDeduction: 10000,
      taxDeduction: 5000,
      grossSalary: 125100,
      netSalary: 110100,
      annualCtc: 1501200,
      currency: "INR",
    });
  });

  it("defaults currency to INR and rejects missing required components", async () => {
    const employee = await createEmployee();
    const missing = salaryBody();
    delete (missing as Record<string, unknown>).hra;

    const response = await assignSalary(employee.id, missing);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");

    const success = await assignSalary(employee.id, salaryBody({ currency: undefined }));
    expect(success.status).toBe(201);
    expect(success.body.data.currency).toBe("INR");
  });

  it("rejects zero or negative base, negative components, overprecision, and out-of-range values", async () => {
    const employee = await createEmployee();
    const invalidCases = [
      { base: 0 },
      { base: -1 },
      { hra: -0.01 },
      { special_allowance: -1 },
      { pf_deduction: -1 },
      { tax_deduction: -1 },
      { base: 1.001 },
      { base: 21_474_836.48 },
    ];

    for (const overrides of invalidCases) {
      const response = await assignSalary(employee.id, salaryBody(overrides));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await prisma.salary.count({ where: { employeeId: employee.id } })).toBe(0);
  });

  it("rejects negative net salary with NET_SALARY_NEGATIVE", async () => {
    const employee = await createEmployee();
    const response = await assignSalary(
      employee.id,
      salaryBody({ base: 100, hra: 0, special_allowance: 0, pf_deduction: 60, tax_deduction: 41 }),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("NET_SALARY_NEGATIVE");
    expect(await prisma.salary.count({ where: { employeeId: employee.id } })).toBe(0);
  });

  it("rejects currencies, computed fields, and invalid calendar dates", async () => {
    const employee = await createEmployee();
    for (const overrides of [
      { currency: "USD" },
      { gross_salary: 1200 },
      { net: 100 },
      { annual_ctc: 1000 },
      { effective_from: "2025-02-29" },
    ]) {
      const response = await assignSalary(employee.id, salaryBody(overrides));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("requires effective_from on or after joining and handles missing employees", async () => {
    const employee = await createEmployee("2026-01-15");
    const early = await assignSalary(employee.id, salaryBody({ effective_from: "2026-01-14" }));
    expect(early.status).toBe(400);
    expect(early.body.error.code).toBe("VALIDATION_ERROR");

    const missing = await assignSalary("emp_missing");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("RESOURCE_NOT_FOUND");
  });

  it("rejects salary assignment to resigned employees", async () => {
    const employee = await createEmployee("2000-01-01", "RESIGNED");
    const response = await assignSalary(employee.id);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMPLOYEE_INACTIVE");
  });

  it("closes the previous period a day before revisions and preserves salary history", async () => {
    const employee = await createEmployee();
    const first = await assignSalary(employee.id, salaryBody({ effective_from: "2026-01-15" }));
    expect(first.status).toBe(201);

    const secondStart = "2027-01-01";
    const second = await assignSalary(
      employee.id,
      salaryBody({ base: 2000, effective_from: secondStart }),
    );
    expect(second.status).toBe(201);
    expect(second.body.data.effective_from).toBe(secondStart);

    const history = await prisma.salary.findMany({
      where: { employeeId: employee.id },
      orderBy: { effectiveFrom: "asc" },
    });
    expect(history).toHaveLength(2);
    expect(history[0].effectiveTo).toBe(previousCalendarDate(secondStart));
    expect(history[0].base).toBe(100001);
    expect(history[1].base).toBe(200000);

    const apiHistory = await request(app).get(`/api/v1/employees/${employee.id}/salary/history`);
    expect(apiHistory.status).toBe(200);
    expect(apiHistory.body.data.map((salary: { effective_from: string }) => salary.effective_from)).toEqual([
      secondStart,
      "2026-01-15",
    ]);
    expect(apiHistory.body.meta).toEqual({ page: 1, page_size: 20, total: 2 });
  });

  it("rejects duplicate or out-of-order starts and permits non-overlapping past-dated revisions", async () => {
    const employee = await createEmployee();
    const firstStart = addDays(currentBusinessDate(), -100);
    const first = await assignSalary(employee.id, salaryBody({ effective_from: firstStart }));
    expect(first.status).toBe(201);

    const duplicate = await assignSalary(employee.id, salaryBody({ effective_from: firstStart, base: 2000 }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("SALARY_PERIOD_OVERLAP");

    const earlier = addDays(firstStart, -1);
    const backdated = await assignSalary(employee.id, salaryBody({ effective_from: earlier, base: 2000 }));
    expect(backdated.status).toBe(409);
    expect(backdated.body.error.code).toBe("SALARY_PERIOD_OVERLAP");

    const retroactiveStart = addDays(firstStart, 20);
    const retroactive = await assignSalary(employee.id, salaryBody({ effective_from: retroactiveStart, base: 2000 }));
    expect(retroactive.status).toBe(201);
    expect(retroactive.body.data.effective_from).toBe(retroactiveStart);

    const records = await prisma.salary.findMany({ where: { employeeId: employee.id }, orderBy: { effectiveFrom: "asc" } });
    expect(records).toHaveLength(2);
    expect(records[0].effectiveTo).toBe(previousCalendarDate(retroactiveStart));
    expect(records[0].base).toBe(100001);
    expect(records[1].base).toBe(200000);
  });

  it("serializes concurrent assignments without overlapping salary periods", async () => {
    const employee = await createEmployee();
    const dateOne = addDays(currentBusinessDate(), 30);
    const dateTwo = addDays(currentBusinessDate(), 60);
    const responses = await Promise.all([
      assignSalary(employee.id, salaryBody({ effective_from: dateOne })),
      assignSalary(employee.id, salaryBody({ effective_from: dateTwo, base: 2000 })),
    ]);

    expect(responses.every((response) => response.status === 201 || response.status === 409)).toBe(true);
    expect(responses.some((response) => response.status === 201)).toBe(true);

    const records = await prisma.salary.findMany({ where: { employeeId: employee.id }, orderBy: { effectiveFrom: "asc" } });
    for (let index = 1; index < records.length; index += 1) {
      expect(records[index - 1].effectiveTo).not.toBeNull();
      expect(records[index - 1].effectiveTo! < records[index].effectiveFrom).toBe(true);
    }
  });
});

describe("Current salary APIs", () => {
  it("returns the salary effective today and not a future revision", async () => {
    const employee = await createEmployee();
    const today = currentBusinessDate();
    const current = await assignSalary(employee.id, salaryBody({ effective_from: today, base: 1000 }));
    expect(current.status).toBe(201);

    const futureDate = addDays(today, 20);
    const future = await assignSalary(employee.id, salaryBody({ effective_from: futureDate, base: 2000 }));
    expect(future.status).toBe(201);

    const response = await request(app).get(`/api/v1/employees/${employee.id}/salary`);
    expect(response.status).toBe(200);
    expect(response.body.data.effective_from).toBe(today);
    expect(response.body.data.base).toBe(1000);
    expect(response.body.data.effective_to).toBe(previousCalendarDate(futureDate));
  });

  it("returns 404 when the employee has no salary currently effective", async () => {
    const employee = await createEmployee();
    const response = await request(app).get(`/api/v1/employees/${employee.id}/salary`);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("RESOURCE_NOT_FOUND");
    expect(response.body.error.message).toContain("No salary is currently effective");
  });

  it("returns unknown and soft-deleted employees as not found", async () => {
    const unknown = await request(app).get("/api/v1/employees/emp_missing/salary/history");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("RESOURCE_NOT_FOUND");

    const employee = await createEmployee();
    await request(app).delete(`/api/v1/employees/${employee.id}`).expect(204);
    const deleted = await request(app).get(`/api/v1/employees/${employee.id}/salary`);
    expect(deleted.status).toBe(404);
    expect(deleted.body.error.code).toBe("RESOURCE_NOT_FOUND");
  });

  it("paginates salary history while retaining future, current, and past rows", async () => {
    const employee = await createEmployee();
    const today = currentBusinessDate();
    await assignSalary(employee.id, salaryBody({ effective_from: "2020-01-01" })).then((r) => expect(r.status).toBe(201));
    await assignSalary(employee.id, salaryBody({ effective_from: today, base: 1100 })).then((r) => expect(r.status).toBe(201));
    await assignSalary(employee.id, salaryBody({ effective_from: addDays(today, 30), base: 1200 })).then((r) => expect(r.status).toBe(201));

    const page = await request(app).get(`/api/v1/employees/${employee.id}/salary/history?page=2&page_size=2`);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toEqual({ page: 2, page_size: 2, total: 3 });
    expect(page.body.data[0].effective_from).toBe("2020-01-01");
  });
});
