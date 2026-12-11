import { Router } from "express";
import { expenseSummaryQuerySchema } from "./expense-summary.schemas";
import { getExpenseSummary } from "./expense-summary.service";

export const expenseSummaryRouter = Router();

expenseSummaryRouter.get("/expenses/summary", async (req, res) => {
  const query = expenseSummaryQuerySchema.parse(req.query);
  res.json({ data: await getExpenseSummary(query) });
});
