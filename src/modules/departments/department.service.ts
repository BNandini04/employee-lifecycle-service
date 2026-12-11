import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/AppError";
import { createId } from "../../utils/ids";
import { writeAuditLog } from "../audit/audit.service";

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function createDepartment(name: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const department = await tx.department.create({
        data: { id: createId("dep_"), name },
      });
      await writeAuditLog(tx, {
        entityType: "DEPARTMENT",
        entityId: department.id,
        action: "DEPARTMENT_CREATED",
        details: { name: department.name },
      });
      return department;
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(409, "DUPLICATE_DEPARTMENT", "A department with this name already exists");
    }
    throw error;
  }
}

export async function listDepartments(skip: number, take: number) {
  const [data, total] = await Promise.all([
    prisma.department.findMany({
      orderBy: { name: "asc" },
      skip,
      take,
    }),
    prisma.department.count(),
  ]);

  return { data, total };
}
