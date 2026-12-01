export function parseNonNegativeInt(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) return null;
  return parsed;
}

export function currencyCodeError(value: string): string | null {
  if (!/^[A-Za-z]{3}$/.test(value.trim()))
    return "Use a three-letter currency code.";
  return null;
}

export function countryCodeError(value: string): string | null {
  if (!/^[A-Za-z]{2}$/.test(value.trim()))
    return "Use a two-letter country code.";
  return null;
}

export function prefixError(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!/^[A-Za-z0-9-]{1,12}$/.test(trimmed))
    return "Use up to 12 letters, digits, or hyphens.";
  return null;
}
