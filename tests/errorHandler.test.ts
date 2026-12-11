import type { NextFunction, Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "../src/middleware/errorHandler";

function captureResponse() {
  let statusCode = 0;
  let body: unknown;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  return {
    res,
    result: () => ({ statusCode, body }),
  };
}

describe("errorHandler", () => {
  it("formats Zod failures as VALIDATION_ERROR", () => {
    const parsed = z.object({ name: z.string() }).safeParse({});
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      return;
    }

    const captured = captureResponse();
    errorHandler(
      parsed.error,
      {} as Request,
      captured.res,
      (() => undefined) as NextFunction,
    );

    expect(captured.result()).toEqual({
      statusCode: 400,
      body: {
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: [
            {
              path: "name",
              message: "Invalid input: expected string, received undefined",
            },
          ],
        },
      },
    });
  });
});
