export type PresetId = "uk" | "eu" | "us" | "in" | "gulf" | "custom";

export const presetOptions: readonly { id: PresetId; label: string }[] = [
  { id: "uk", label: "United Kingdom" },
  { id: "eu", label: "European Union" },
  { id: "us", label: "United States" },
  { id: "in", label: "India" },
  { id: "gulf", label: "Gulf" },
  { id: "custom", label: "Custom" },
];

export const euCountries = [
  { code: "IE", name: "Ireland" },
  { code: "FR", name: "France" },
  { code: "DE", name: "Germany" },
] as const;

export const gulfCountries = [
  { code: "AE", name: "United Arab Emirates" },
  { code: "SA", name: "Saudi Arabia" },
  { code: "BH", name: "Bahrain" },
  { code: "OM", name: "Oman" },
  { code: "QA", name: "Qatar" },
  { code: "KW", name: "Kuwait" },
] as const;

const knownCurrency: Record<string, string> = {
  AE: "AED",
  BH: "BHD",
  DE: "EUR",
  FR: "EUR",
  GB: "GBP",
  IE: "EUR",
  IN: "INR",
  KW: "KWD",
  OM: "OMR",
  QA: "QAR",
  SA: "SAR",
  US: "USD",
};

export function currencyForCountry(country: string): string | undefined {
  return knownCurrency[country.trim().toUpperCase()];
}

export function presetForCountry(country: string): PresetId {
  const code = country.trim().toUpperCase();
  if (code === "GB") return "uk";
  if (code === "US") return "us";
  if (code === "IN") return "in";
  if (euCountries.some((item) => item.code === code)) return "eu";
  if (gulfCountries.some((item) => item.code === code)) return "gulf";
  return "custom";
}

export function countryForPreset(preset: PresetId, selected: string): string {
  if (preset === "uk") return "GB";
  if (preset === "us") return "US";
  if (preset === "in") return "IN";
  return selected.trim().toUpperCase();
}

export function presetHint(preset: string): string {
  if (preset === "eu")
    return "There is no single EU rate. Choose the country whose preset should fill the tax rows.";
  if (preset === "gulf")
    return "Gulf rates differ by country. Choose the country whose preset should fill the tax rows.";
  if (preset === "us")
    return "United States rows stay at 0 until a state rate is supplied.";
  if (preset === "in")
    return "India has no preset tax row. A GST rate can be added in settings.";
  if (preset === "custom")
    return "Enter a two-letter country code. A currency is required when the country has no preset.";
  if (preset === "uk")
    return "The preset fills GBP and the UK tax rows. The practice can edit the rows later.";
  return "Choose the region whose preset should fill currency and tax.";
}
