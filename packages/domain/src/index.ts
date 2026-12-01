export { DomainError } from "./errors.ts";
export { err, ok } from "./result.ts";
export type { Err, Ok, Result } from "./result.ts";

export {
  divideRoundHalfAwayFromZero,
  multiplyDivideRoundHalfAwayFromZero,
  roundHalfAwayFromZero,
} from "./money.ts";

export {
  DEFAULT_BILL_TOLERANCE_MINOR,
  assessBill,
  listTaxPresetRows,
  materialCategories,
  priceIndiaLine,
  priceLine,
  pricePresetLine,
  rateFromBasisPoints,
  replaceBasisPoints,
  supplyUsStateRate,
} from "./tax.ts";
export type {
  BillComparison,
  IndiaPricing,
  MaterialCategory,
  PricedComponent,
  PricedLine,
  TaxComponentCode,
  TaxPresetRow,
  TaxRate,
} from "./tax.ts";

export {
  isMaterialClass,
  materialClassLabels,
  materialClasses,
  starterMaterialClass,
} from "./materials.ts";
export type { MaterialClass } from "./materials.ts";

export {
  isWriteOffReason,
  planWriteOff,
  writeOffReasons,
  writeOffValueMinor,
} from "./write-off.ts";
export type {
  PlannedWriteOff,
  WriteOffFailure,
  WriteOffReason,
} from "./write-off.ts";

export { civilInPeriod, stockPicture } from "./picture.ts";
export type {
  ExpiryView,
  LowView,
  OrderedView,
  PictureDispense,
  PictureItem,
  PictureLot,
  PictureOrderLine,
  PicturePeriod,
  PictureReceiptLine,
  PictureWriteOff,
  ReceivedView,
  SpendView,
  StockClassView,
  StockPicture,
  UsedByView,
  WastageLineView,
} from "./picture.ts";

export {
  clinicalUnitsFromPacks,
  costPerClinicalUnit,
  needsReorder,
  receiveBuyPacks,
} from "./pack.ts";
export type { BuyPackReceipt } from "./pack.ts";

export {
  authorizeDispense,
  authorizeUndo,
  canPostDelivery,
  capabilities,
  hasCapability,
  roles,
} from "./permissions.ts";
export type {
  Capability,
  DispenseAuthFailure,
  DispenseAuthorization,
  Role,
} from "./permissions.ts";

export { assertStockLot, parseInstantMs, parseIsoDate } from "./lot.ts";
export type { StockLot } from "./lot.ts";

export {
  drawFifo,
  inDateClinicalUnits,
  isExpired,
  quarantinedClinicalUnits,
} from "./fifo.ts";
export type { FifoDraw, FifoFailure, FifoSelection } from "./fifo.ts";

export {
  UNDO_WINDOW_MS,
  commitDispense,
  undoDispense,
  withinUndoWindow,
} from "./dispense.ts";
export type {
  DispenseCommit,
  DispenseFailure,
  DispenseRecord,
  UndoFailure,
} from "./dispense.ts";

export { ean13CheckDigit, normalizeGtin } from "./barcode.ts";
export type { BarcodeFailure } from "./barcode.ts";

export { eanModuleCandidates } from "./scanline.ts";

export { recallByLotCode } from "./recall.ts";
export type {
  RecallPracticeBalance,
  RecallReport,
  RecallRoomBalance,
} from "./recall.ts";

export { planClinicalMove } from "./transfer.ts";
export type {
  ClinicalMove,
  ClinicalMoveFailure,
  MovableLot,
} from "./transfer.ts";

export { postDelivery } from "./delivery.ts";
export type { DeliveryLotDraft, PostedDelivery } from "./delivery.ts";

export {
  assessSupplierInvoice,
  markInvoiceAccepted,
  planPartialReceipt,
  purchaseOrderOpen,
} from "./purchasing.ts";
export type {
  PartialReceiptFailure,
  PlannedPartialReceipt,
  PlannedReceiptLine,
  PurchaseOrderLineState,
} from "./purchasing.ts";
