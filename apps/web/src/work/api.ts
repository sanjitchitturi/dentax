export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly attemptsRemaining: number | null;
  readonly remainingClinicalUnits: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    attemptsRemaining: number | null = null,
    remainingClinicalUnits: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.attemptsRemaining = attemptsRemaining;
    this.remainingClinicalUnits = remainingClinicalUnits;
  }
}

type ApiMethod = "GET" | "POST" | "PATCH" | "DELETE";

type ApiOptions = {
  method?: ApiMethod;
  body?: unknown;
  headers?: Record<string, string>;
};

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "The request could not be completed.";
}

export function pinFailureText(error: ApiError): string {
  if (error.attemptsRemaining === null) return error.message;
  const noun =
    error.attemptsRemaining === 1 ? "attempt remains" : "attempts remain";
  return `${error.message} ${String(error.attemptsRemaining)} ${noun}.`;
}

export function resourcePath(base: string, id: string): string {
  return `${base}/${encodeURIComponent(id)}`;
}

export async function api<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const method =
    options.method ?? (options.body === undefined ? "GET" : "POST");
  let response: Response;
  try {
    const headers = new Headers(options.headers);
    if (options.body !== undefined && !headers.has("content-type"))
      headers.set("content-type", "application/json");
    response = await fetch(path, {
      method,
      credentials: "include",
      headers,
      body: options.body === undefined ? null : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "offline", "The practice API did not respond.");
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text.trim() !== "") {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    if (
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504
    ) {
      throw new ApiError(0, "offline", "The practice API did not respond.");
    }
    const error = readError(payload);
    throw new ApiError(
      response.status,
      error.code,
      error.message,
      error.attemptsRemaining,
      error.remainingClinicalUnits,
    );
  }
  return payload as T;
}

function readError(payload: unknown): {
  code: string;
  message: string;
  attemptsRemaining: number | null;
  remainingClinicalUnits: number | null;
} {
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("error" in payload)
  ) {
    return {
      code: "request_failed",
      message: "The request was not accepted.",
      attemptsRemaining: null,
      remainingClinicalUnits: null,
    };
  }
  const error = payload.error;
  if (typeof error !== "object" || error === null) {
    return {
      code: "request_failed",
      message: "The request was not accepted.",
      attemptsRemaining: null,
      remainingClinicalUnits: null,
    };
  }
  const body = error as Record<string, unknown>;
  const code = typeof body.code === "string" ? body.code : "request_failed";
  const message =
    typeof body.message === "string"
      ? body.message
      : "The request was not accepted.";
  const attemptsRemaining =
    typeof body.attemptsRemaining === "number" ? body.attemptsRemaining : null;
  const remainingClinicalUnits =
    typeof body.remainingClinicalUnits === "number" &&
    Number.isSafeInteger(body.remainingClinicalUnits)
      ? body.remainingClinicalUnits
      : null;
  return { code, message, attemptsRemaining, remainingClinicalUnits };
}
