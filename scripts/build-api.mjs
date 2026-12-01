import * as esbuild from "esbuild";
import { mkdirSync } from "node:fs";

mkdirSync("server-bundle", { recursive: true });

await esbuild.build({
  entryPoints: ["apps/server/src/vercel.ts"],
  outfile: "server-bundle/dentax-handler.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  minify: true,
  keepNames: true,
  sourcemap: false,
  logLevel: "info",
  external: ["pg", "pg-native", "pg-cloudflare", "stripe"],
});
