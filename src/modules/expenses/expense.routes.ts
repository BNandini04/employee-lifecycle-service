import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../utils/AppError";
import { createPageMeta } from "../../utils/pagination";
import {
  approveExpenseSchema,
  createExpenseSchema,
  listExpensesSchema,
  patchExpenseSchema,
  rejectExpenseSchema,
} from "./expense.schemas";
import {
  approveExpense,
  createExpense,
  deleteExpense,
  getExpense,
  listEmployeeExpenses,
  patchExpense,
  payExpense,
  rejectExpense,
  submitExpense,
} from "./expense.service";

const idSchema = z.string().min(1);
const expenseId = (value: string) => idSchema.parse(value);

export const expenseRouter = Router();

expenseRouter.post("/employees/:id/expenses", async (req, res) => {
  const employeeId = idSchema.parse(req.params.id);
  const input = createExpenseSchema.parse(req.body);
  res.status(201).json({ data: await createExpense(employeeId, input) });
});

expenseRouter.get("/employees/:id/expenses", async (req, res) => {
  const employeeId = idSchema.parse(req.params.id);
  const query = listExpensesSchema.parse(req.query);
  const result = await listEmployeeExpenses(employeeId, query);
  res.json({ data: result.data, meta: createPageMeta(query.page, query.page_size, result.total) });
});

expenseRouter.get("/expenses/:id", async (req, res) => {
  res.json({ data: await getExpense(expenseId(req.params.id)) });
});

expenseRouter.patch("/expenses/:id", async (req, res) => {
  const input = patchExpenseSchema.parse(req.body);
  res.json({ data: await patchExpense(expenseId(req.params.id), input) });
});

expenseRouter.delete("/expenses/:id", async (req, res) => {
  await deleteExpense(expenseId(req.params.id));
  res.status(204).send();
});

expenseRouter.post("/expenses/:id/submit", async (req, res) => {
  if (Object.keys(req.body ?? {}).length > 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Submit request does not accept a body");
  }
  res.json({ data: await submitExpense(expenseId(req.params.id)) });
});

expenseRouter.post("/expenses/:id/approve", async (req, res) => {
  const input = approveExpenseSchema.parse(req.body);
  res.json({ data: await approveExpense(expenseId(req.params.id), input) });
});

expenseRouter.post("/expenses/:id/reject", async (req, res) => {
  const input = rejectExpenseSchema.parse(req.body);
  res.json({ data: await rejectExpense(expenseId(req.params.id), input) });
});

expenseRouter.post("/expenses/:id/pay", async (req, res) => {
  if (Object.keys(req.body ?? {}).length > 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Pay request does not accept a body");
  }
  res.json({ data: await payExpense(expenseId(req.params.id)) });
});
