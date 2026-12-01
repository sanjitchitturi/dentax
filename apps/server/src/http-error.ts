export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Readonly<Record<string, string | number | boolean | null>>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Readonly<Record<string, string | number | boolean | null>> = {},
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const RESULT_HTTP: Record<string, { status: number; message: string }> = {
  receipt_forbidden: {
    status: 403,
    message: "This role cannot post a delivery.",
  },
  forbidden: { status: 403, message: "This role cannot do that." },
  witness_required: {
    status: 422,
    message: "A different staff id must confirm a high-risk dispense.",
  },
  witness_same_as_dispenser: {
    status: 422,
    message: "The confirming staff id must be different.",
  },
  none_in_date: {
    status: 409,
    message: "No in-date lot has stock for this item.",
  },
  insufficient_in_date: {
    status: 409,
    message: "In-date stock is short of the requested quantity.",
  },
  quantity_not_positive: {
    status: 400,
    message: "Quantity must be a positive number of clinical units.",
  },
  window_closed: {
    status: 409,
    message: "Undo is available for five minutes after the dispense is saved.",
  },
  already_undone: { status: 409, message: "This dispense was already undone." },
  lot_missing: {
    status: 409,
    message: "A lot from this dispense is no longer on record.",
  },
  no_rate: {
    status: 422,
    message: "This practice has no tax rate for that category.",
  },
  state_required: {
    status: 400,
    message: "India GST needs the practice state and the supplier state.",
  },
  slab_invalid: {
    status: 400,
    message: "India GST needs a valid slab in basis points.",
  },
  invalid_characters: { status: 400, message: "A GTIN must be digits." },
  invalid_length: {
    status: 400,
    message: "A GTIN must be 13 digits, or 14 digits with a leading zero.",
  },
  check_digit: { status: 400, message: "The GTIN check digit is not valid." },
  empty_receipt: { status: 400, message: "Enter the packs to receive." },
  unknown_line: { status: 404, message: "That order line was not found." },
  duplicate_line: { status: 400, message: "An order line was repeated." },
  nothing_remaining: {
    status: 409,
    message: "That line is already fully received.",
  },
  over_receipt: {
    status: 409,
    message: "Those packs are more than the order still has open.",
  },
  already_accepted: {
    status: 409,
    message: "This invoice is already accepted.",
  },
  bad_quantity: {
    status: 400,
    message: "Quantity must be a positive number of clinical units.",
  },
  insufficient: {
    status: 409,
    message: "That lot does not have those clinical units.",
  },
  same_location: { status: 409, message: "Choose a different room." },
  catalog_unmatched: {
    status: 409,
    message: "The receiving practice has no matching material.",
  },
  quantity_exceeds_lot: {
    status: 409,
    message: "That write-off is more than the units on the lot.",
  },
  reason_invalid: { status: 400, message: "Choose a write-off reason." },
};

export function failResult(code: string): HttpError {
  const known = RESULT_HTTP[code];
  if (known === undefined) {
    return new HttpError(400, code, "The request was not accepted.");
  }
  return new HttpError(known.status, code, known.message);
}
