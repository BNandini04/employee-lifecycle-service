import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../utils/AppError";
import { createPageMeta } from "../../utils/pagination";
import { createSalarySchema, salaryHistoryQuerySchema } from "./salary.schemas";
import { assignSalary, getCurrentSalary, getSalaryHistory } from "./salary.service";

const employeeIdSchema = z.string().min(1);
const computedFields = ["gross", "net", "gross_salary", "net_salary", "annual_ctc"] as const;

function parseSalaryBody(body: unknown) {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    for (const field of computedFields) {
      if (Object.hasOwn(body, field)) {
        const message = `${field} is computed and cannot be supplied`;
        throw new AppError(400, "VALIDATION_ERROR", message, [{ path: field, message }]);
      }
    }
  }
  return createSalarySchema.parse(body);
}

export const salaryRouter = Router();

salaryRouter.post("/:id/salary", async (req, res) => {
  const employeeId = employeeIdSchema.parse(req.params.id);
  const input = parseSalaryBody(req.body);
  const salary = await assignSalary(employeeId, input);
  res.status(201).json({ data: salary });
});

salaryRouter.get("/:id/salary/history", async (req, res) => {
  const employeeId = employeeIdSchema.parse(req.params.id);
  const query = salaryHistoryQuerySchema.parse(req.query);
  const skip = (query.page - 1) * query.page_size;
  const result = await getSalaryHistory(employeeId, skip, query.page_size);
  res.json({
    data: result.data,
    meta: createPageMeta(query.page, query.page_size, result.total),
  });
});

salaryRouter.get("/:id/salary", async (req, res) => {
  const employeeId = employeeIdSchema.parse(req.params.id);
  const salary = await getCurrentSalary(employeeId);
  res.json({ data: salary });
});
