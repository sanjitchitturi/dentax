import {
  starterMaterialClass,
  type MaterialCategory,
  type MaterialClass,
} from "@dentax/domain";

export interface StarterMaterial {
  readonly name: string;
  readonly packSize: number;
  readonly clinicalUnit: string;
  readonly taxCategory: MaterialCategory;
  readonly materialClass: MaterialClass;
  readonly reorderLevel: number;
  readonly highRisk: boolean;
}

/**
 * Asked for by the practice. Pack size is the clinical units in one buy pack.
 * Tax class follows the domain categories. GTINs and depot prices are absent.
 */
const starterSeeds = [
  {
    name: "Articaine cartridges",
    packSize: 50,
    clinicalUnit: "cartridge",
    taxCategory: "medicine",
    reorderLevel: 50,
    highRisk: false,
  },
  {
    name: "Lidocaine cartridges",
    packSize: 50,
    clinicalUnit: "cartridge",
    taxCategory: "medicine",
    reorderLevel: 50,
    highRisk: false,
  },
  {
    name: "Mepivacaine cartridges",
    packSize: 50,
    clinicalUnit: "cartridge",
    taxCategory: "medicine",
    reorderLevel: 50,
    highRisk: false,
  },
  {
    name: "Composite",
    packSize: 1,
    clinicalUnit: "syringe",
    taxCategory: "standard",
    reorderLevel: 1,
    highRisk: false,
  },
  {
    name: "Bonding agent",
    packSize: 1,
    clinicalUnit: "bottle",
    taxCategory: "standard",
    reorderLevel: 1,
    highRisk: false,
  },
  {
    name: "Endodontic files",
    packSize: 6,
    clinicalUnit: "file",
    taxCategory: "standard",
    reorderLevel: 6,
    highRisk: false,
  },
  {
    name: "Nitrile gloves",
    packSize: 100,
    clinicalUnit: "glove",
    taxCategory: "standard",
    reorderLevel: 100,
    highRisk: false,
  },
] as const;

export const starterMaterials: readonly StarterMaterial[] = starterSeeds.map(
  (seed) => {
    const materialClass = starterMaterialClass(seed.name);
    if (materialClass === null) {
      throw new Error(`Starter material ${seed.name} has no clinical class.`);
    }
    return { ...seed, materialClass };
  },
);
