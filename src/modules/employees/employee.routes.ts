import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../utils/AppError";
import { createPageMeta } from "../../utils/pagination";
import {
  createEmployeeSchema,
  listEmployeesSchema,
  patchEmployeeSchema,
} from "./employee.schemas";
import {
  createEmployee,
  deleteEmployee,
  getEmployee,
  listEmployees,
  patchEmployee,
  toApiEmployee,
} from "./employee.service";

const idSchema = z.string().min(1);
const readOnlyPatchFields = ["status", "employee_code", "date_of_joining"] as const;

function parseEmployeePatch(body: unknown) {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const field of readOnlyPatchFields) {
      if (Object.hasOwn(body, field)) {
        const message = `${field} is read-only and cannot be changed`;
        throw new AppError(400, "VALIDATION_ERROR", message, [{ path: field, message }]);
      }
    }
  }
  return patchEmployeeSchema.parse(body);
}

export const employeeRouter = Router();

employeeRouter.post("/", async (req, res) => {
  const input = createEmployeeSchema.parse(req.body);
  const employee = await createEmployee(input);
  res.status(201).json({ data: toApiEmployee(employee) });
});

employeeRouter.get("/", async (req, res) => {
  const input = listEmployeesSchema.parse(req.query);
  const result = await listEmployees(input);
  res.json({
    data: result.data,
    meta: createPageMeta(input.page, input.page_size, result.total),
  });
});

employeeRouter.get("/:id", async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const employee = await getEmployee(id);
  res.json({ data: toApiEmployee(employee) });
});

employeeRouter.patch("/:id", async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const input = parseEmployeePatch(req.body);
  const employee = await patchEmployee(id, input);
  res.json({ data: employee });
});

employeeRouter.delete("/:id", async (req, res) => {
  const id = idSchema.parse(req.params.id);
  await deleteEmployee(id);
  res.status(204).send();
});
