export const columns = [
  "name",
  "category",
  "unit",
  "packSize",
  "price",
  "minimum",
  "supplier",
];
const optionalColumns = [
  "code",
  "brand",
  "description",
  "supplierCode",
  "manufacturerCode",
  "gtin",
  "purchaseUnit",
  "vat",
  "target",
  "reorder",
  "defaultLocation",
  "storage",
];
export function parseCatalogue(input) {
  const cells = [];
  let row = [],
    value = "",
    inside = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (inside && input[i + 1] === '"') {
        value += '"';
        i++;
      } else inside = !inside;
    } else if (!inside && c === ",") {
      row.push(value.trim());
      value = "";
    } else if (!inside && c === "\n") {
      row.push(value.trim());
      if (row.some(Boolean)) cells.push(row);
      row = [];
      value = "";
    } else value += c;
  }
  if (inside) throw Error("An opening quote is missing its closing quote.");
  row.push(value.trim());
  if (row.some(Boolean)) cells.push(row);
  const headers = cells.shift() || [];
  if (columns.some((k) => !headers.includes(k)))
    throw Error("Required columns: " + columns.join(", "));
  if (!cells.length || cells.length > 500)
    throw Error("Choose a file with 1–500 materials.");
  return cells.map((r, i) => {
    const x = Object.fromEntries(
      columns.map((k) => [k, r[headers.indexOf(k)]]),
    );
    if (r.length !== headers.length || columns.some((k) => !x[k]))
      throw Error("Missing value on row " + (i + 2));
    for (const k of optionalColumns) {
      const idx = headers.indexOf(k);
      if (idx >= 0 && r[idx] !== "") x[k] = r[idx];
    }
    return x;
  });
}
