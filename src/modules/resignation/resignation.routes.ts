import { ExitClearanceCode } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../utils/AppError";
import { createResignationSchema, updateClearanceSchema } from "./resignation.schemas";
import {
  createResignation,
  exitEmployee,
  getEmployeeResignation,
  updateClearance,
  withdrawResignation,
} from "./resignation.service";

const idSchema = z.string().min(1);
const clearanceCodeSchema = z.nativeEnum(ExitClearanceCode);

export const resignationRouter = Router();

resignationRouter.post("/employees/:id/resignation", async (req, res) => {
  const employeeId = idSchema.parse(req.params.id);
  const input = createResignationSchema.parse(req.body);
  res.status(201).json({ data: await createResignation(employeeId, input) });
});

resignationRouter.get("/employees/:id/resignation", async (req, res) => {
  const employeeId = idSchema.parse(req.params.id);
  res.json({ data: await getEmployeeResignation(employeeId) });
});

resignationRouter.post("/resignations/:id/withdraw", async (req, res) => {
  if (Object.keys(req.body ?? {}).length > 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Withdraw request does not accept a body");
  }
  res.json({ data: await withdrawResignation(idSchema.parse(req.params.id)) });
});

resignationRouter.post("/resignations/:id/exit", async (req, res) => {
  if (Object.keys(req.body ?? {}).length > 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Exit request does not accept a body");
  }
  res.json({ data: await exitEmployee(idSchema.parse(req.params.id)) });
});

resignationRouter.patch("/resignations/:id/clearance/:code", async (req, res) => {
  const codeResult = clearanceCodeSchema.safeParse(req.params.code);
  if (!codeResult.success) throw new AppError(404, "RESOURCE_NOT_FOUND", "Clearance task was not found");
  const input = updateClearanceSchema.parse(req.body);
  const result = await updateClearance(idSchema.parse(req.params.id), codeResult.data, input);
  res.json({ data: result });
});
