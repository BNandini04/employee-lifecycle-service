import { z } from "zod";

const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().positive().max(100).default(20),
});

export function parsePagination(query: unknown) {
  const { page, page_size: pageSize } = paginationSchema.parse(query);

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
  };
}

export function createPageMeta(page: number, pageSize: number, total: number) {
  return { page, page_size: pageSize, total };
}
