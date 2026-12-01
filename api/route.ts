import type { IncomingMessage, ServerResponse } from "node:http";

export const config = { api: { bodyParser: false } };

type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
) => void | Promise<void>;

function withOriginalApiPath(req: IncomingMessage): IncomingMessage {
  const rawUrl = req.url ?? "/";
  const current = new URL(rawUrl, "http://dentax.local");
  const dentaxPath = current.searchParams.get("__dentaxPath");
  current.searchParams.delete("__dentaxPath");
  current.searchParams.delete("path");
  current.searchParams.delete("...path");

  if (dentaxPath !== null) {
    const suffix = dentaxPath.replace(/^\/+|\/+$/g, "");
    current.pathname = suffix === "" ? "/api" : `/api/${suffix}`;
  } else {
    const candidates = [
      req.headers["x-forwarded-uri"],
      req.headers["x-invoke-path"],
      req.headers["x-vercel-forwarded-path"],
      req.headers["x-matched-path"],
    ];
    for (const candidate of candidates) {
      const value = Array.isArray(candidate) ? candidate[0] : candidate;
      if (typeof value === "string" && value.startsWith("/api")) {
        const original = new URL(value, "http://dentax.local");
        current.pathname = original.pathname;
        break;
      }
    }
  }

  return Object.assign(req, { url: `${current.pathname}${current.search}` });
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const loaded = (await import("../server-bundle/dentax-handler.mjs")) as {
    default: Handler;
  };
  await loaded.default(withOriginalApiPath(req), res);
}
