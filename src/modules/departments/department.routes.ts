import { Router } from "express";
import { createDepartmentSchema } from "./department.schemas";
import { createDepartment, listDepartments } from "./department.service";
import { createPageMeta, parsePagination } from "../../utils/pagination";

export const departmentRouter = Router();

departmentRouter.post("/", async (req, res) => {
  const input = createDepartmentSchema.parse(req.body);
  const department = await createDepartment(input.name);

  res.status(201).json({
    data: {
      id: department.id,
      name: department.name,
      created_at: department.createdAt,
      updated_at: department.updatedAt,
    },
  });
});

departmentRouter.get("/", async (req, res) => {
  const pagination = parsePagination(req.query);
  const result = await listDepartments(pagination.skip, pagination.pageSize);

  res.json({
    data: result.data.map((department) => ({
      id: department.id,
      name: department.name,
      created_at: department.createdAt,
      updated_at: department.updatedAt,
    })),
    meta: createPageMeta(pagination.page, pagination.pageSize, result.total),
  });
});
