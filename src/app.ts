import express from "express";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";
import { departmentRouter } from "./modules/departments/department.routes";
import { employeeRouter } from "./modules/employees/employee.routes";
import { onboardingRouter } from "./modules/onboarding/onboarding.routes";
import { salaryRouter } from "./modules/salary/salary.routes";
import { documentRouter } from "./modules/documents/document.routes";
import { expenseRouter } from "./modules/expenses/expense.routes";
import { resignationRouter } from "./modules/resignation/resignation.routes";
import { expenseSummaryRouter } from "./modules/reports/expense-summary.routes";

export function createApp() {
  const app = express();

  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/api/v1/departments", departmentRouter);
  app.use("/api/v1/employees", onboardingRouter);
  app.use("/api/v1/employees", salaryRouter);
  app.use("/api/v1/employees", employeeRouter);
  app.use("/api/v1", documentRouter);
  app.use("/api/v1", expenseRouter);
  app.use("/api/v1", resignationRouter);
  app.use("/api/v1/reports", expenseSummaryRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
