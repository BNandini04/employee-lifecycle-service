import { z } from "zod";

export const createDepartmentSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
  })
  .strict();

export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
