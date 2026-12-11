import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/config/prisma";
import { createApp } from "../src/app";
import { documentUploadRoot } from "../src/modules/documents/document.storage";

const app = createApp();
let departmentId: string;
let verifierId: string;

function employeeBody() {
  return {
    first_name: "Document",
    last_name: "Tester",
    email: `${randomUUID()}@example.test`,
    phone: "+91-9876543210",
    department_id: departmentId,
    designation: "Engineer",
    date_of_joining: "2026-01-15",
    employment_type: "FULL_TIME",
  };
}

async function createEmployee() {
  const result = await request(app).post("/api/v1/employees").send(employeeBody());
  expect(result.status).toBe(201);
  return result.body.data as { id: string };
}

const files = {
  pdf: { body: Buffer.from("%PDF-1.7\nSample PDF"), name: "proof.pdf", mime: "application/pdf" },
  jpeg: { body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), name: "photo.jpg", mime: "image/jpeg" },
  png: { body: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]), name: "image.png", mime: "image/png" },
};

async function upload(employeeId: string, docType = "ID_PROOF", file = files.pdf) {
  return request(app)
    .post(`/api/v1/employees/${employeeId}/documents`)
    .field("doc_type", docType)
    .attach("file", file.body, { filename: file.name, contentType: file.mime });
}

async function verify(id: string, status: "PENDING" | "VERIFIED" | "REJECTED" = "VERIFIED", verifiedBy = verifierId) {
  return request(app).patch(`/api/v1/documents/${id}`).send({ status, verified_by: verifiedBy });
}

async function completeAllTasks(employeeId: string) {
  for (const code of ["ID_VERIFICATION", "OFFER_LETTER_SIGNED", "BANK_DETAILS", "TAX_FORMS", "ASSET_ALLOCATION", "INDUCTION"]) {
    const result = await request(app).patch(`/api/v1/employees/${employeeId}/onboarding/tasks/${code}`).send({ status: "COMPLETED" });
    expect(result.status).toBe(200);
  }
}

beforeAll(async () => {
  const department = await request(app).post("/api/v1/departments").send({ name: `Documents ${randomUUID()}` });
  expect(department.status).toBe(201);
  departmentId = department.body.data.id;
  verifierId = (await createEmployee()).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Document APIs", () => {
  it("accepts PDF, JPEG, and PNG and creates PENDING documents with generated IDs", async () => {
    const employee = await createEmployee();
    for (const file of Object.values(files)) {
      const response = await upload(employee.id, "OTHER", file);
      expect(response.status).toBe(201);
      expect(response.body.data).toMatchObject({
        id: expect.stringMatching(/^doc_/), employee_id: employee.id, doc_type: "OTHER",
        file_name: file.name, mime_type: file.mime, status: "PENDING",
      });
      expect(response.body.data.storage_path).toBeUndefined();
      expect(response.body.data.uploaded_at).toBeTruthy();
    }
  });

  it("rejects missing/invalid fields, unsupported formats, misleading MIME types, and files over 5 MB", async () => {
    const employee = await createEmployee();
    const missing = await request(app).post(`/api/v1/employees/${employee.id}/documents`).field("doc_type", "ID_PROOF");
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("VALIDATION_ERROR");

    const badType = await upload(employee.id, "PASSPORT");
    expect(badType.status).toBe(400);
    expect(badType.body.error.code).toBe("VALIDATION_ERROR");

    const unsupported = await request(app).post(`/api/v1/employees/${employee.id}/documents`)
      .field("doc_type", "ID_PROOF").attach("file", Buffer.from("GIF89a"), { filename: "bad.gif", contentType: "image/gif" });
    expect(unsupported.status).toBe(415);

    const misleading = await request(app).post(`/api/v1/employees/${employee.id}/documents`)
      .field("doc_type", "ID_PROOF").attach("file", Buffer.from("plain text"), { filename: "not-a-pdf.pdf", contentType: "application/pdf" });
    expect(misleading.status).toBe(415);

    const tooLarge = await request(app).post(`/api/v1/employees/${employee.id}/documents`)
      .field("doc_type", "ID_PROOF").attach("file", Buffer.alloc(5 * 1024 * 1024 + 1, 65), { filename: "big.pdf", contentType: "application/pdf" });
    expect(tooLarge.status).toBe(413);
  });

  it("rejects unknown employees and lists documents with filters and pagination", async () => {
    const missing = await upload("emp_unknown");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("RESOURCE_NOT_FOUND");

    const employee = await createEmployee();
    await upload(employee.id, "ID_PROOF");
    await upload(employee.id, "OFFER_LETTER", files.png);
    await upload(employee.id, "OTHER", files.jpeg);
    const page = await request(app).get(`/api/v1/employees/${employee.id}/documents?page=1&page_size=2`);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(2);
    expect(page.body.meta).toMatchObject({ page: 1, page_size: 2, total: 3 });
    const filtered = await request(app).get(`/api/v1/employees/${employee.id}/documents?status=PENDING&doc_type=ID_PROOF`);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].doc_type).toBe("ID_PROOF");
  });

  it("verifies or rejects pending documents and makes terminal transitions conflict", async () => {
    const employee = await createEmployee();
    const uploaded = await upload(employee.id);
    const pendingTransition = await verify(uploaded.body.data.id, "PENDING");
    expect(pendingTransition.status).toBe(409);
    const verified = await verify(uploaded.body.data.id);
    expect(verified.status).toBe(200);
    expect(verified.body.data).toMatchObject({ status: "VERIFIED", verified_by: verifierId });
    expect(verified.body.data.verified_at).toBeTruthy();
    const second = await verify(uploaded.body.data.id, "REJECTED");
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("INVALID_STATUS_TRANSITION");

    const another = await upload(employee.id, "OTHER", files.png);
    const rejected = await verify(another.body.data.id, "REJECTED");
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe("REJECTED");
    const missingVerifier = await request(app).patch(`/api/v1/documents/${another.body.data.id}`).send({ status: "VERIFIED" });
    expect(missingVerifier.status).toBe(409);
    expect(missingVerifier.body.error.code).toBe("VERIFIER_REQUIRED");
    const invalidTransition = await request(app).patch(`/api/v1/documents/${another.body.data.id}`).send({ status: "PENDING", verified_by: verifierId });
    expect(invalidTransition.status).toBe(409);
  });

  it("accepts any non-empty verifier identifier and permits only one concurrent terminal verification", async () => {
    const employee = await createEmployee();
    const uploaded = await upload(employee.id);
    const externalVerifier = await verify(uploaded.body.data.id, "VERIFIED", "external-reviewer-1");
    expect(externalVerifier.status).toBe(200);
    expect(externalVerifier.body.data.verified_by).toBe("external-reviewer-1");

    const emptyTarget = await upload(employee.id);
    const emptyVerifier = await request(app).patch(`/api/v1/documents/${emptyTarget.body.data.id}`)
      .send({ status: "VERIFIED", verified_by: " " });
    expect(emptyVerifier.status).toBe(409);
    expect(emptyVerifier.body.error.code).toBe("VERIFIER_REQUIRED");

    const concurrentTarget = await upload(employee.id);
    const results = await Promise.all([
      verify(concurrentTarget.body.data.id, "VERIFIED"),
      verify(concurrentTarget.body.data.id, "REJECTED"),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  });

  it("activates only after six tasks and both required documents, regardless of completion order", async () => {
    const docsLast = await createEmployee();
    await completeAllTasks(docsLast.id);
    const idProof = await upload(docsLast.id, "ID_PROOF");
    const offer = await upload(docsLast.id, "OFFER_LETTER", files.png);
    await verify(idProof.body.data.id);
    await verify(offer.body.data.id);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: docsLast.id } })).status).toBe("ACTIVE");

    const tasksLast = await createEmployee();
    const taskIdProof = await upload(tasksLast.id, "ID_PROOF");
    const taskOffer = await upload(tasksLast.id, "OFFER_LETTER", files.png);
    await verify(taskIdProof.body.data.id);
    await verify(taskOffer.body.data.id);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: tasksLast.id } })).status).toBe("ONBOARDING");
    await completeAllTasks(tasksLast.id);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: tasksLast.id } })).status).toBe("ACTIVE");

    const rejected = await createEmployee();
    await completeAllTasks(rejected.id);
    const rejectedDoc = await upload(rejected.id, "ID_PROOF");
    await verify(rejectedDoc.body.data.id, "REJECTED");
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: rejected.id } })).status).toBe("ONBOARDING");
    const missing = await createEmployee();
    await completeAllTasks(missing.id);
    expect((await prisma.employee.findUniqueOrThrow({ where: { id: missing.id } })).status).toBe("ONBOARDING");
  });

  it("downloads uploaded bytes and returns 404 for unknown documents", async () => {
    const employee = await createEmployee();
    const uploaded = await upload(employee.id);
    const downloaded = await request(app).get(`/api/v1/documents/${uploaded.body.data.id}/download`);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.from(downloaded.body).subarray(0, 5).toString()).toBe("%PDF-");
    const unknown = await request(app).get("/api/v1/documents/doc_unknown/download");
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("RESOURCE_NOT_FOUND");
  });

  it("removes unreferenced document rows and files when deleting an onboarding employee", async () => {
    const employee = await createEmployee();
    const uploaded = await upload(employee.id, "OTHER");
    const row = await prisma.document.findUniqueOrThrow({ where: { id: uploaded.body.data.id } });
    const response = await request(app).delete(`/api/v1/employees/${employee.id}`);
    expect(response.status).toBe(204);
    expect(await prisma.document.findUnique({ where: { id: row.id } })).toBeNull();
    await expect(access(`${documentUploadRoot()}/${row.storagePath}`)).rejects.toThrow();
    expect((await request(app).get(`/api/v1/employees/${employee.id}/documents`)).status).toBe(404);
  });
});
