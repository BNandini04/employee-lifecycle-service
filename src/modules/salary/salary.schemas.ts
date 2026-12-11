import { z } from "zod";
import { isCalendarDate } from "../../utils/dates";

// SQLite INTEGER / Prisma Int stores signed 32-bit paise values.
const MAX_DATABASE_INT = 2_147_483_647;

function isAtMostTwoDecimals(value: number): boolean {
  const paise = Math.round(value * 100);
  return Math.abs(value * 100 - paise) < 1e-7;
}

function fitsDatabaseInt(value: number): boolean {
  const paise = Math.round(value * 100);
  return Number.isSafeInteger(paise) && paise <= MAX_DATABASE_INT;
}

const nonNegativeMoney = z
  .number()
  .finite()
  .min(0)
  .refine(isAtMostTwoDecimals, "Amount must have no more than two decimal places")
  .refine(fitsDatabaseInt, "Amount exceeds the supported INR range");

export const createSalarySchema = z
  .object({
    base: z
      .number()
      .finite()
      .positive()
      .refine(isAtMostTwoDecimals, "Amount must have no more than two decimal places")
      .refine(fitsDatabaseInt, "Amount exceeds the supported INR range"),
    hra: nonNegativeMoney,
    special_allowance: nonNegativeMoney,
    pf_deduction: nonNegativeMoney,
    tax_deduction: nonNegativeMoney,
    effective_from: z.string().refine(isCalendarDate, "Must be a real calendar date in YYYY-MM-DD format"),
    currency: z.literal("INR").default("INR"),
  })
  .strict();

export const salaryHistoryQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().positive().max(100).default(20),
});

export type CreateSalaryInput = z.infer<typeof createSalarySchema>;
