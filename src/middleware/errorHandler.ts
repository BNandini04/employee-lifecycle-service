import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/AppError";

type JsonParseError = SyntaxError & {
  status: number;
  type: string;
};

function isJsonParseError(err: unknown): err is JsonParseError {
  if (!(err instanceof SyntaxError)) {
    return false;
  }

  const parseError = err as SyntaxError & { status?: number; type?: string };
  return parseError.status === 400 && parseError.type === "entity.parse.failed";
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (isJsonParseError(err)) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid JSON body",
        details: [],
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: err.issues.map((issue) => ({
          path: issue.path.map(String).join("."),
          message: issue.message,
        })),
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
    return;
  }

  console.error(err);
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Internal server error",
      details: [],
    },
  });
};
