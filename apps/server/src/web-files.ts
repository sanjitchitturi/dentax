import { createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";

const types: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

export function serveWeb(
  req: IncomingMessage,
  res: ServerResponse,
  root: string,
): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const pathname = requestPath(req.url);
  if (pathname === null || pathname.startsWith("/api")) return false;
  const rootPath = resolve(root);
  if (!existsSync(rootPath)) return false;
  const asset = pathname === "/" ? "/index.html" : pathname;
  const file = containedFile(rootPath, asset);
  if (file !== null && isFile(file)) {
    sendFile(req, res, file);
    return true;
  }
  if (extname(asset) !== "") return false;
  const shell = containedFile(rootPath, "/index.html");
  if (shell === null || !isFile(shell)) return false;
  sendFile(req, res, shell);
  return true;
}

function requestPath(url: string | undefined): string | null {
  if (url === undefined || url === "") return "/";
  try {
    return new URL(url, "http://127.0.0.1").pathname;
  } catch {
    return null;
  }
}

function containedFile(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const full = resolve(root, `.${decoded}`);
  if (full !== root && !full.startsWith(`${root}${sep}`)) return null;
  return full;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
): void {
  const shell =
    file.endsWith(`${sep}index.html`) || file.endsWith(`${sep}sw.js`);
  res.writeHead(200, {
    "content-type": types[extname(file)] ?? "application/octet-stream",
    "cache-control": shell ? "no-cache" : "public, max-age=3600",
    "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on("error", () => {
    res.end();
  });
  stream.pipe(res);
}
