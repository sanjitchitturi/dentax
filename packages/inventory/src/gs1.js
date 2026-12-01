function normalizeGtin13(raw) {
  const digits = String(raw || "").trim();
  if (!/^\d+$/.test(digits)) return "";
  if (digits.length === 14 && digits.startsWith("0")) return digits.slice(1);
  if (digits.length === 13) return digits;
  return "";
}

function gs1DateToIso(yymmdd) {
  if (!/^\d{6}$/.test(yymmdd)) return "";
  const year = 2000 + Number(yymmdd.slice(0, 2));
  const month = Number(yymmdd.slice(2, 4));
  let day = Number(yymmdd.slice(4, 6));
  if (month < 1 || month > 12) return "";
  if (day === 0) {
    day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  }
  const iso =
    String(year) +
    "-" +
    String(month).padStart(2, "0") +
    "-" +
    String(day).padStart(2, "0");
  const parsed = new Date(iso + "T12:00:00Z");
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== iso
  )
    return "";
  return iso;
}

/**
 * Extract GTIN, expiry date, batch/lot, and serial number from plain EAN-13/GTIN-14
 * or GS1-128 / DataMatrix strings (both parenthesized and FNC1-delimited forms).
 */
export function parseBarcodeInput(input) {
  const raw = String(input || "").trim();
  if (!raw)
    return { gtin: "", batch: "", expiry: "", serialNumber: "", raw: "" };

  const direct = normalizeGtin13(raw);
  if (direct) {
    return { gtin: direct, batch: "", expiry: "", serialNumber: "", raw };
  }

  let gtin = "";
  let batch = "";
  let expiry = "";
  let serialNumber = "";

  if (/\(\d{2,4}\)/.test(raw)) {
    const pattern = /\((\d{2,4})\)([^()]+)/g;
    let match;
    while ((match = pattern.exec(raw)) !== null) {
      const [, ai, val] = match;
      const value = val.replace(/\x1d/g, "").trim();
      if (ai === "01") gtin = normalizeGtin13(value) || value.slice(0, 14);
      else if (ai === "17") expiry = gs1DateToIso(value.slice(0, 6)) || expiry;
      else if (ai === "10") batch = value;
      else if (ai === "21") serialNumber = value;
    }
    return { gtin, batch, expiry, serialNumber, raw };
  }

  // Unparenthesized GS1-128 / DataMatrix element string (strip leading symbology id ]C1 / ]d2 / ]Q3)
  let rest = raw.replace(/^\](?:C1|d2|Q3|e0)/i, "");
  if (rest.startsWith("01") && /^\d{14}/.test(rest.slice(2, 16))) {
    const GS = "\x1d";
    let cursor = 0;
    while (cursor < rest.length) {
      if (rest[cursor] === GS) {
        cursor += 1;
        continue;
      }
      const ai2 = rest.slice(cursor, cursor + 2);
      if (ai2 === "01" && /^\d{14}/.test(rest.slice(cursor + 2, cursor + 16))) {
        const rawGtin = rest.slice(cursor + 2, cursor + 16);
        gtin = normalizeGtin13(rawGtin) || rawGtin;
        cursor += 16;
      } else if (
        ai2 === "17" &&
        /^\d{6}/.test(rest.slice(cursor + 2, cursor + 8))
      ) {
        expiry = gs1DateToIso(rest.slice(cursor + 2, cursor + 8)) || expiry;
        cursor += 8;
      } else if (
        ai2 === "11" &&
        /^\d{6}/.test(rest.slice(cursor + 2, cursor + 8))
      ) {
        cursor += 8;
      } else if (ai2 === "10" || ai2 === "21") {
        const end = rest.indexOf(GS, cursor + 2);
        const value =
          end === -1 ? rest.slice(cursor + 2) : rest.slice(cursor + 2, end);
        if (ai2 === "10") batch = value.trim();
        else serialNumber = value.trim();
        cursor = end === -1 ? rest.length : end + 1;
      } else {
        break;
      }
    }
  }

  return { gtin, batch, expiry, serialNumber, raw };
}
