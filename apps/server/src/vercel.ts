import type { IncomingMessage, ServerResponse } from "node:http";
import {
  isInventoryRequest,
  serveInventory,
} from "@dentax/inventory/server/http.js";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";

let app: ReturnType<typeof createApp> | undefined;
export default async function vercelHandler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (isInventoryRequest(req)) return serveInventory(req, res);
  app ??= createApp({ db: openDatabase() });
  app(req, res);
}
