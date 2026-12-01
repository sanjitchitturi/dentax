export function storageSettings(env = process.env) {
  if (env.VERCEL_ENV !== "preview") return env;
  return {
    VERCEL: env.VERCEL,
    DATABASE_URL: env.DENTAX_PREVIEW_DATABASE_URL || env.DENTAX_UK_DATABASE_URL,
    POSTGRES_URL: env.DENTAX_PREVIEW_DATABASE_URL || env.DENTAX_UK_POSTGRES_URL,
    DATABASE_URL_UNPOOLED: env.DENTAX_UK_DATABASE_URL_UNPOOLED,
    POSTGRES_URL_NON_POOLING: env.DENTAX_UK_POSTGRES_URL_NON_POOLING,
  };
}

export function inventoryConnection(env = process.env) {
  const settings = storageSettings(env);
  const url = settings.POSTGRES_URL || settings.DATABASE_URL;
  if (!url)
    throw Error("Practice storage is unavailable. Please try again later.");
  return url;
}
