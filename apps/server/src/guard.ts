import { DomainError } from "@dentax/domain";
import { HttpError } from "./http-error.ts";

export function finish<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    throw normalizeError(error);
  }
}

function normalizeError(error: unknown): Error {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof DomainError) {
    return new HttpError(400, error.code, error.message);
  }
  const message = error instanceof Error ? error.message : "";
  if (message.includes("UNIQUE constraint failed")) {
    return new HttpError(409, "duplicate", "That value is already in use.");
  }
  if (message.includes("FOREIGN KEY constraint failed")) {
    return new HttpError(409, "in_use", "That record is still in use.");
  }
  if (message.includes("CHECK constraint failed")) {
    return new HttpError(
      400,
      "invalid_body",
      "A value is outside the allowed range.",
    );
  }
  if (
    message.includes("audit rows are append-only") ||
    message.includes("not authorized")
  ) {
    return new HttpError(
      405,
      "audit_append_only",
      "Audit rows cannot be changed.",
    );
  }
  return error instanceof Error
    ? error
    : new Error("The request could not be completed.");
}
