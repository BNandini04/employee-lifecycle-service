import { EmploymentType, EmployeeStatus } from "@prisma/client";
import { z } from "zod";
import { isCalendarDate } from "../../utils/dates";

const joiningDateSchema = z.string().refine(isCalendarDate, "Must be a real calendar date in YYYY-MM-DD format");

const employeeFields = {
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  phone: z.string().trim().min(1).max(30),
  department_id: z.string().min(1),
  designation: z.string().trim().min(1).max(100),
  date_of_joining: joiningDateSchema,
  employment_type: z.nativeEnum(EmploymentType),
  manager_id: z.string().min(1).nullable().optional(),
};

export const createEmployeeSchema = z.object(employeeFields).strict();

export const patchEmployeeSchema = z
  .object({
    first_name: employeeFields.first_name.optional(),
    last_name: employeeFields.last_name.optional(),
    email: employeeFields.email.optional(),
    phone: employeeFields.phone.optional(),
    department_id: employeeFields.department_id.optional(),
    designation: employeeFields.designation.optional(),
    employment_type: employeeFields.employment_type.optional(),
    manager_id: employeeFields.manager_id,
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, "At least one editable field must be provided");

export const listEmployeesSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().positive().max(100).default(20),
  status: z.nativeEnum(EmployeeStatus).optional(),
  department_id: z.string().min(1).optional(),
  q: z.string().trim().max(100).optional(),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;
export type PatchEmployeeInput = z.infer<typeof patchEmployeeSchema>;
export type EmployeeListInput = z.infer<typeof listEmployeesSchema>;
