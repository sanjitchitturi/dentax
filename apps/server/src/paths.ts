import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const sourceDirectory = dirname(fileURLToPath(import.meta.url));

/** Package root for `apps/server`. Runtime SQLite lives under `data/`. */
export const serverPackageRoot = dirname(sourceDirectory);

/** Local system of record. The directory is gitignored because it holds practice data. */
export const defaultDatabasePath = join(
  serverPackageRoot,
  "data",
  "dentax.sqlite",
);

/** Production bundle for the practice site. Absent during API-only development. */
export const defaultWebRoot = join(serverPackageRoot, "..", "web", "dist");
