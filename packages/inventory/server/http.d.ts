import type { IncomingMessage, ServerResponse } from "node:http";
export function isInventoryRequest(req: IncomingMessage): boolean;
export function serveInventory(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void>;
