import { createServer, request as httpRequest, type Server } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { serveWeb } from "./web-files.ts";

describe("practice site files", () => {
  let root = "";
  let secret = "";
  let server: Server | null = null;
  let base = "";

  afterEach(async () => {
    if (server !== null) {
      const current = server;
      server = null;
      await new Promise<void>((resolve, reject) => {
        current.close((error) =>
          error === undefined ? resolve() : reject(error),
        );
      });
    }
    if (secret !== "") rmSync(secret, { force: true });
    if (root !== "") rmSync(root, { recursive: true, force: true });
  });

  it("serves the app shell and refuses paths outside the bundle", async () => {
    root = mkdtempSync(join(tmpdir(), "dentax-web-"));
    secret = join(tmpdir(), `dentax-secret-${basename(root)}.txt`);
    mkdirSync(join(root, "assets"));
    writeFileSync(join(root, "index.html"), "<p>Dentax shell</p>");
    writeFileSync(join(root, "assets", "app.js"), "console.log(1)");
    writeFileSync(
      join(root, "assets", "stockroom.jpg"),
      Buffer.from([255, 216, 255, 217]),
    );
    writeFileSync(secret, "secret");
    base = await listen();

    const home = await fetch(`${base}/`);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Dentax shell");
    expect(home.headers.get("content-type")).toContain("text/html");

    const route = await fetch(`${base}/app/dispense`);
    expect(route.status).toBe(200);
    expect(await route.text()).toContain("Dentax shell");

    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("console.log(1)");

    const photo = await fetch(`${base}/assets/stockroom.jpg`, {
      method: "HEAD",
    });
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");

    const missing = await fetch(`${base}/assets/missing.js`);
    expect(missing.status).toBe(404);

    const escaped = await rawGet(base, `/%2e%2e/${basename(secret)}`);
    expect(escaped.status).toBe(404);
    expect(escaped.body).not.toContain("secret");
  });

  function rawGet(
    origin: string,
    path: string,
  ): Promise<{ status: number; body: string }> {
    const url = new URL(origin);
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        { hostname: url.hostname, port: url.port, path, method: "GET" },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => {
            resolve({
              status: response.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          });
        },
      );
      req.on("error", reject);
      req.end();
    });
  }

  function listen(): Promise<string> {
    const current = createServer((req, res) => {
      if (serveWeb(req, res, root)) return;
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("missing");
    });
    server = current;
    return new Promise((resolve) => {
      current.listen(0, "127.0.0.1", () => {
        const address = current.address();
        if (address === null || typeof address === "string")
          throw new Error("Test server did not bind.");
        resolve(`http://127.0.0.1:${String(address.port)}`);
      });
    });
  }
});
