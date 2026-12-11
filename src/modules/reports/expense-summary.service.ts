import { ExpenseCategory, ExpenseStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import type { ExpenseSummaryQuery } from "./expense-summary.schemas";

const statuses = [
  ExpenseStatus.DRAFT,
  ExpenseStatus.SUBMITTED,
  ExpenseStatus.APPROVED,
  ExpenseStatus.REJECTED,
  ExpenseStatus.PAID,
];
const categories = [
  ExpenseCategory.TRAVEL,
  ExpenseCategory.MEALS,
  ExpenseCategory.EQUIPMENT,
  ExpenseCategory.SOFTWARE,
  ExpenseCategory.OTHER,
];

function monthBounds(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
  return { start: `${month}-01`, end: `${nextMonth}-01` };
}

export async function getExpenseSummary(input: ExpenseSummaryQuery) {
  const { start, end } = monthBounds(input.month);
  const where = { expenseDate: { gte: start, lt: end } };
  const [byStatus, byCategory] = await prisma.$transaction([
    prisma.expense.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.expense.groupBy({
      by: ["category"],
      where,
      _count: { _all: true },
      _sum: { amount: true },
    }),
  ]);

  const statusRows = new Map(byStatus.map((row) => [row.status, row]));
  const categoryRows = new Map(byCategory.map((row) => [row.category, row]));
  const claimCount = byStatus.reduce((sum, row) => sum + row._count._all, 0);
  const claimedPaise = byStatus.reduce((sum, row) => sum + (row._sum.amount ?? 0), 0);
  const paidRow = statusRows.get(ExpenseStatus.PAID);

  return {
    month: input.month,
    currency: "INR",
    total_claim_count: claimCount,
    total_claimed_amount: claimedPaise / 100,
    paid_claim_count: paidRow?._count._all ?? 0,
    paid_amount: (paidRow?._sum.amount ?? 0) / 100,
    by_status: statuses.map((status) => {
      const row = statusRows.get(status);
      return {
        status,
        claim_count: row?._count._all ?? 0,
        total_amount: (row?._sum.amount ?? 0) / 100,
      };
    }),
    by_category: categories.map((category) => {
      const row = categoryRows.get(category);
      return {
        category,
        claim_count: row?._count._all ?? 0,
        total_amount: (row?._sum.amount ?? 0) / 100,
      };
    }),
  };
}
