const scale = 1000;
export function quantity(value) {
  const n = Number(value);
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    String(value).trim() === "" ||
    !Number.isFinite(n) ||
    n < 0 ||
    n > 10000000 ||
    Math.abs(Math.round(n * scale) - n * scale) > 0.000002
  )
    throw Error(
      "Enter a positive quantity or zero, with up to three decimal places.",
    );
  return Math.round(n * scale) / scale;
}
export function packUnits(packs, unitsPerPack) {
  const left = BigInt(Math.round(quantity(packs) * scale));
  const right = BigInt(Math.round(quantity(unitsPerPack) * scale));
  const product = left * right;
  if (product % 1000n !== 0n)
    throw Error(
      "The pack conversion is smaller than the stock unit precision.",
    );
  return quantity(Number(product / 1000n) / scale);
}
export function localDay(instant = new Date(), zone = "Europe/London") {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date(instant))
      .map((p) => [p.type, p.value]),
  );
  return parts.year + "-" + parts.month + "-" + parts.day;
}
export function shiftDay(n, base = localDay()) {
  const date =
    base instanceof Date ? localDay(base) : String(base).slice(0, 10);
  return new Date(Date.parse(date + "T12:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
}

// Quantity, pack price and percentages use three decimal places. Round the entire line once.
export function purchaseAmounts(
  qty,
  price,
  discount = 0,
  vat = 0,
  shipping = 0,
  minimum = 0,
) {
  const milli = 1000n;
  const fullRate = 100n * milli;
  const fixed = (value) => BigInt(Math.round(quantity(value) * Number(milli)));
  const rebate = fixed(discount);
  const tax = fixed(vat);
  if (rebate > fullRate || tax > fullRate)
    throw Error("Enter a percentage between 0 and 100.");
  const goodsDenominator = milli * milli * fullRate;
  const discountedGoods = fixed(qty) * fixed(price) * (fullRate - rebate);
  const denominator = goodsDenominator * fullRate;
  const delivery = fixed(shipping) * (denominator / milli);
  function pennies(numerator) {
    const result = (numerator * 100n + denominator / 2n) / denominator;
    if (result > BigInt(Number.MAX_SAFE_INTEGER))
      throw Error("Order value exceeds the supported range.");
    return Number(result);
  }
  return {
    netPence: pennies(discountedGoods * fullRate + delivery),
    grossPence: pennies(discountedGoods * (fullRate + tax) + delivery),
    meetsMinimum:
      discountedGoods >= fixed(minimum) * (goodsDenominator / milli),
  };
}
