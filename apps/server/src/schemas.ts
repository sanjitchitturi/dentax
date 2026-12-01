import {
  capabilities,
  isMaterialClass,
  materialCategories,
  type Capability,
  type MaterialCategory,
  type MaterialClass,
} from "@dentax/domain";
import { z, type ZodType } from "zod";
import { HttpError } from "./http-error.ts";

const label = z.string().trim().min(1).max(80);
const civilDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date.");
const positiveInt = z.int().positive();
const nonNegativeInt = z.int().nonnegative();

const categorySchema = z
  .string()
  .refine((value): value is MaterialCategory => isMaterialCategory(value), {
    message: "Tax category must be medicine or standard.",
  });

const materialClassSchema = z
  .string()
  .refine((value): value is MaterialClass => isMaterialClass(value), {
    message: "Choose a clinical material class.",
  });

const capabilitySchema = z
  .string()
  .refine((value): value is Capability => isCapability(value), {
    message: "Capability is not recognized.",
  });

const componentSchema = z
  .string()
  .refine(
    (value): value is "VAT" | "sales_tax" =>
      value === "VAT" || value === "sales_tax",
    {
      message: "Tax component must be VAT or sales_tax.",
    },
  );

export const createPracticeBody = z.strictObject({
  country: z.string().trim().length(2),
  passphrase: z.string().trim().min(8).max(200),
  legalName: z.string().trim().max(200).optional(),
  tradingName: z.string().trim().max(200).optional(),
  documentAddress: z.string().trim().max(500).optional(),
  state: z.string().trim().max(80).optional(),
  currency: z.string().trim().length(3).optional(),
});

export const practicePatchBody = z.strictObject({
  legalName: z.string().trim().max(200).optional(),
  tradingName: z.string().trim().max(200).optional(),
  documentAddress: z.string().trim().max(500).optional(),
  state: z.string().trim().max(80).optional(),
  country: z.string().trim().length(2).optional(),
  currency: z.string().trim().length(3).optional(),
  minorUnitExponent: z.int().min(0).max(3).optional(),
  billToleranceMinor: nonNegativeInt.optional(),
});

export const trustBody = z.strictObject({
  code: z.string().trim().toUpperCase().min(4).max(40),
  passphrase: z.string().trim().min(8).max(200),
});

export const passphraseBody = z.strictObject({
  passphrase: z.string().trim().min(8).max(200),
});

export const pinBody = z.strictObject({
  staffId: label,
  pin: z.string().regex(/^\d{4,6}$/),
});

export const staffBody = z.strictObject({
  label,
  roleId: label,
  pin: z.string().regex(/^\d{4,6}$/),
});

export const staffPatchBody = z.strictObject({
  label: label.optional(),
  roleId: label.optional(),
  pin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
});

export const roleBody = z.strictObject({
  label,
  capabilities: z.array(capabilitySchema).min(1).max(capabilities.length),
});

export const rolePatchBody = z.strictObject({
  label: label.optional(),
  capabilities: z
    .array(capabilitySchema)
    .min(1)
    .max(capabilities.length)
    .optional(),
});

export const taxRatePatchBody = z.strictObject({
  basisPoints: nonNegativeInt,
});

export const taxRateCreateBody = z.strictObject({
  category: categorySchema,
  label,
  basisPoints: nonNegativeInt,
  component: componentSchema,
});

export const usStateBody = z.strictObject({
  basisPoints: nonNegativeInt,
});

export const roomBody = z.strictObject({
  name: label,
});

export const supplierBody = z.strictObject({
  name: label,
  currency: z.string().trim().length(3).optional(),
  defaultTaxCategory: z.union([categorySchema, z.null()]).optional(),
});

export const supplierPatchBody = z.strictObject({
  name: label.optional(),
  currency: z.string().trim().length(3).optional(),
  defaultTaxCategory: z.union([categorySchema, z.null()]).optional(),
});

const gtinField = z.union([z.string().trim().max(32), z.null()]);

export const catalogBody = z.strictObject({
  name: label,
  packSize: positiveInt,
  clinicalUnit: z.string().trim().min(1).max(40),
  taxCategory: categorySchema,
  materialClass: materialClassSchema,
  gtin: gtinField.optional(),
  reorderLevel: nonNegativeInt.optional(),
  highRisk: z.boolean().optional(),
});

export const catalogPatchBody = z.strictObject({
  name: label.optional(),
  packSize: positiveInt.optional(),
  clinicalUnit: z.string().trim().min(1).max(40).optional(),
  taxCategory: categorySchema.optional(),
  materialClass: materialClassSchema.optional(),
  gtin: gtinField.optional(),
  reorderLevel: nonNegativeInt.optional(),
  highRisk: z.boolean().optional(),
});

export const writeOffBody = z.strictObject({
  quantityClinicalUnits: positiveInt,
  reason: z.enum(["expired", "damaged", "opened_unused", "other"]),
});

export const deliveryBody = z.strictObject({
  supplierId: label.optional(),
  roomId: label,
  printedBillMinor: nonNegativeInt,
  supplierState: z.string().trim().min(1).max(80).optional(),
  lines: z
    .array(
      z.strictObject({
        catalogItemId: label,
        buyPacks: positiveInt,
        lotCode: label,
        expiryDate: civilDate,
        packCostMinor: nonNegativeInt,
        slabBasisPoints: nonNegativeInt.optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const dispenseBody = z.strictObject({
  catalogItemId: label,
  roomId: label,
  quantityClinicalUnits: positiveInt,
  asOfDate: civilDate.optional(),
  witnessId: z.string().trim().min(1).max(80).nullable().optional(),
});

export const quarantineBody = z.strictObject({
  lotCode: label,
});

export const groupBody = z.strictObject({
  name: label,
});

export const groupJoinBody = z.strictObject({
  code: z.string().trim().min(8).max(16),
});

export const transferBody = z.strictObject({
  lotId: label,
  quantityClinicalUnits: positiveInt,
  destinationRoomId: label,
  destinationPracticeId: label.optional(),
});

const orderLineBody = z.strictObject({
  catalogItemId: label,
  orderedPacks: positiveInt,
});

export const purchaseOrderBody = z.strictObject({
  supplierId: label,
  lines: z.array(orderLineBody).min(1).max(100),
});

export const purchaseOrderPatchBody = z.strictObject({
  lines: z.array(orderLineBody).min(1).max(100),
});

export const purchaseReceiptBody = z.strictObject({
  roomId: label,
  printedBillMinor: nonNegativeInt,
  supplierState: z.string().trim().min(1).max(80).optional(),
  lines: z
    .array(
      z.strictObject({
        lineId: label,
        buyPacks: positiveInt,
        lotCode: label,
        expiryDate: civilDate,
        packCostMinor: nonNegativeInt,
        slabBasisPoints: nonNegativeInt.optional(),
      }),
    )
    .min(1)
    .max(100),
});

export const invoiceBody = z.strictObject({
  supplierId: label,
  deliveryId: label,
  reference: label,
  printedMinor: nonNegativeInt,
});

export function parseBody<S extends ZodType>(
  schema: S,
  body: unknown,
): z.infer<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new HttpError(
      400,
      "invalid_body",
      issue?.message ?? "The request body was not accepted.",
    );
  }
  return parsed.data;
}

export function isMaterialCategory(value: string): value is MaterialCategory {
  return (materialCategories as readonly string[]).includes(value);
}

export function isCapability(value: string): value is Capability {
  return (capabilities as readonly string[]).includes(value);
}
