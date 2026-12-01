import practice from "../api/practice.js";
import plan from "../api/plan.js";
import alerts from "../api/alerts.js";
import webhook from "../api/billing-webhook.js";

const endpoints = new Map([
  ["POST /api/practice", practice],
  ["GET /api/plan", plan],
  ["GET /api/alerts", alerts],
  ["POST /api/billing-webhook", webhook],
]);

export function isInventoryRequest(req) {
  return endpoints.has(
    req.method + " " + new URL(req.url, "http://localhost").pathname,
  );
}

export async function serveInventory(req, res) {
  const path = new URL(req.url, "http://localhost").pathname;
  const handler = endpoints.get(req.method + " " + path);
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify(data));
  };
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  if (handler === practice && req.body === undefined) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1024 * 1024)
        return res.status(413).json({ error: "The upload is too large." });
      chunks.push(Buffer.from(chunk));
    }
    try {
      req.body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return res.status(400).json({ error: "A JSON request is required." });
    }
  }
  if (handler === practice && (!req.body || typeof req.body !== "object"))
    return res.status(400).json({ error: "Invalid practice request." });
  return handler(req, res);
}
