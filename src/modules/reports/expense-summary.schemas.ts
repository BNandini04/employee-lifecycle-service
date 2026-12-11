import { z } from "zod";

export const expenseSummaryQuerySchema = z.object({
  month: z.string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must be in YYYY-MM format with a month from 01 to 12"),
}).strict();

export type ExpenseSummaryQuery = z.infer<typeof expenseSummaryQuerySchema>;
