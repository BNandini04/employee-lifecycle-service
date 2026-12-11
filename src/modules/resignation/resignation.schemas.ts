import { ExitClearanceStatus } from "@prisma/client";
import { z } from "zod";
import { isCalendarDate } from "../../utils/dates";

const calendarDate = z.string().refine(isCalendarDate, "Must be a real calendar date in YYYY-MM-DD format");

export const createResignationSchema = z.object({
  resignation_date: calendarDate,
  last_working_date: calendarDate,
}).strict();

export const updateClearanceSchema = z.object({
  status: z.nativeEnum(ExitClearanceStatus),
}).strict();

export type CreateResignationInput = z.infer<typeof createResignationSchema>;
export type UpdateClearanceInput = z.infer<typeof updateClearanceSchema>;
