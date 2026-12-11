import { EmployeeStatus, type OnboardingTaskCode, type Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/AppError";
import { activateEmployeeIfReady } from "./activation.service";
import { writeAuditLog } from "../audit/audit.service";

export const onboardingTaskOrder: OnboardingTaskCode[] = [
  "ID_VERIFICATION",
  "OFFER_LETTER_SIGNED",
  "BANK_DETAILS",
  "TAX_FORMS",
  "ASSET_ALLOCATION",
  "INDUCTION",
];

export async function getOnboardingTasks(employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { id: true },
  });
  if (!employee) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
  }

  const tasks = await prisma.onboardingTask.findMany({ where: { employeeId } });
  const byCode = new Map(tasks.map((task) => [task.code, task]));

  return onboardingTaskOrder.flatMap((code) => {
    const task = byCode.get(code);
    return task
      ? [{ id: task.id, code: task.code, status: task.status, completed_at: task.completedAt }]
      : [];
  });
}

export async function updateOnboardingTask(
  employeeId: string,
  code: OnboardingTaskCode,
  status: "PENDING" | "COMPLETED",
) {
  return prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findFirst({
      where: { id: employeeId, deletedAt: null },
      select: { id: true, status: true },
    });
    if (!employee) {
      throw new AppError(404, "RESOURCE_NOT_FOUND", "Employee was not found");
    }
    if (employee.status === EmployeeStatus.RESIGNED) {
      throw new AppError(409, "EMPLOYEE_INACTIVE", "Resigned employees cannot be updated");
    }

    const task = await tx.onboardingTask.findUnique({
      where: { employeeId_code: { employeeId, code } },
    });
    if (!task) {
      throw new AppError(404, "RESOURCE_NOT_FOUND", "Onboarding task was not found");
    }

    const updated = await tx.onboardingTask.update({
      where: { id: task.id },
      data: { status, completedAt: status === "COMPLETED" ? new Date() : null },
    });
    await writeAuditLog(tx, {
      entityType: "ONBOARDING_TASK",
      entityId: updated.id,
      action: "ONBOARDING_TASK_UPDATED",
      details: { employee_id: employeeId, task_code: updated.code, from_status: task.status, status: updated.status },
    });
    await activateEmployeeIfReady(employeeId, tx as Prisma.TransactionClient);

    return {
      id: updated.id,
      code: updated.code,
      status: updated.status,
      completed_at: updated.completedAt,
    };
  });
}
