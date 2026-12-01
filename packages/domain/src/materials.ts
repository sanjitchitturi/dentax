export const materialClasses = [
  "restorative",
  "bonding",
  "impression",
  "endodontic",
  "prosthodontic",
  "surgical",
  "preventive",
  "anaesthetics",
  "disposables",
  "sterilisation",
  "laboratory",
] as const;

export type MaterialClass = (typeof materialClasses)[number];

export const materialClassLabels: Readonly<Record<MaterialClass, string>> = {
  restorative: "Restorative materials",
  bonding: "Bonding agents and etchants",
  impression: "Impression materials",
  endodontic: "Endodontic materials",
  prosthodontic: "Prosthodontic materials",
  surgical: "Surgical materials",
  preventive: "Preventive materials",
  anaesthetics: "Anaesthetics",
  disposables: "Disposables",
  sterilisation: "Sterilisation and infection-control products",
  laboratory: "Laboratory materials",
};

export function isMaterialClass(value: string): value is MaterialClass {
  return (materialClasses as readonly string[]).includes(value);
}

/** Starter names keep their labels. The class is the clinical group. */
export function starterMaterialClass(name: string): MaterialClass | null {
  switch (name) {
    case "Composite":
      return "restorative";
    case "Bonding agent":
      return "bonding";
    case "Endodontic files":
      return "endodontic";
    case "Articaine cartridges":
    case "Lidocaine cartridges":
    case "Mepivacaine cartridges":
      return "anaesthetics";
    case "Nitrile gloves":
      return "disposables";
    default:
      return null;
  }
}
