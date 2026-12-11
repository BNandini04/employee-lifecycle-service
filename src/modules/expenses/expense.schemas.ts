import { ExpenseCategory, ExpenseStatus } from "@prisma/client";
import { z } from "zod";
import { isCalendarDate } from "../../utils/dates";

const MAX_AMOUNT_INR = 500_000;

function hasAtMostTwoDecimals(amount: number): boolean {
  const paise = Math.round(amount * 100);
  return Math.abs(amount * 100 - paise) < 1e-7;
}

const amountSchema = z.number().finite().positive().max(MAX_AMOUNT_INR)
  .refine(hasAtMostTwoDecimals, "Amount must have no more than two decimal places");
const dateSchema = z.string().refine(isCalendarDate, "Must be a real calendar date in YYYY-MM-DD format");

export const createExpenseSchema = z.object({
  category: z.nativeEnum(ExpenseCategory),
  amount: amountSchema,
  currency: z.literal("INR").default("INR"),
  expense_date: dateSchema,
  description: z.string().trim().min(5),
  receipt_document_id: z.string().min(1).nullable().optional(),
}).strict();

export const patchExpenseSchema = z.object({
  category: z.nativeEnum(ExpenseCategory).optional(),
  amount: amountSchema.optional(),
  currency: z.literal("INR").optional(),
  expense_date: dateSchema.optional(),
  description: z.string().trim().min(5).optional(),
  receipt_document_id: z.string().min(1).nullable().optional(),
}).strict();

export const listExpensesSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().positive().max(100).default(20),
  status: z.nativeEnum(ExpenseStatus).optional(),
  category: z.nativeEnum(ExpenseCategory).optional(),
});

export const approveExpenseSchema = z.object({
  approver_id: z.string().trim().min(1),
}).strict();

export const rejectExpenseSchema = z.object({
  approver_id: z.string().trim().min(1),
  rejection_reason: z.string().trim().min(1),
}).strict();

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type PatchExpenseInput = z.infer<typeof patchExpenseSchema>;
export type ListExpensesInput = z.infer<typeof listExpensesSchema>;
export type ApproveExpenseInput = z.infer<typeof approveExpenseSchema>;
export type RejectExpenseInput = z.infer<typeof rejectExpenseSchema>;
