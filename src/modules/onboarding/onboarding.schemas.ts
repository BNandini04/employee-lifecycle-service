import { OnboardingTaskCode, OnboardingTaskStatus } from "@prisma/client";
import { z } from "zod";

export const onboardingTaskCodeSchema = z.nativeEnum(OnboardingTaskCode);

export const updateOnboardingTaskSchema = z
  .object({
    status: z.nativeEnum(OnboardingTaskStatus),
  })
  .strict();
