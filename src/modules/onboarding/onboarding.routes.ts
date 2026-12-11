import { Router } from "express";
import { AppError } from "../../utils/AppError";
import { createPageMeta } from "../../utils/pagination";
import { onboardingTaskCodeSchema, updateOnboardingTaskSchema } from "./onboarding.schemas";
import { getOnboardingTasks, updateOnboardingTask } from "./onboarding.service";

export const onboardingRouter = Router();

onboardingRouter.get("/:id/onboarding", async (req, res) => {
  const tasks = await getOnboardingTasks(req.params.id);
  res.json({ data: tasks, meta: createPageMeta(1, 6, tasks.length) });
});

onboardingRouter.patch("/:id/onboarding/tasks/:code", async (req, res) => {
  const codeResult = onboardingTaskCodeSchema.safeParse(req.params.code);
  if (!codeResult.success) {
    throw new AppError(404, "RESOURCE_NOT_FOUND", "Onboarding task was not found");
  }
  const input = updateOnboardingTaskSchema.parse(req.body);
  const task = await updateOnboardingTask(req.params.id, codeResult.data, input.status);
  res.json({ data: task });
});
