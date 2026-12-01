import { describe, expect, it } from "vitest";
import {
  isMaterialClass,
  materialClasses,
  starterMaterialClass,
} from "./materials.ts";

describe("material classes", () => {
  it("lists the eleven clinical classes", () => {
    expect(materialClasses).toHaveLength(11);
    expect(isMaterialClass("anaesthetics")).toBe(true);
    expect(isMaterialClass("medicine")).toBe(false);
  });

  it("maps starter names and leaves other classes empty", () => {
    expect(starterMaterialClass("Composite")).toBe("restorative");
    expect(starterMaterialClass("Bonding agent")).toBe("bonding");
    expect(starterMaterialClass("Endodontic files")).toBe("endodontic");
    expect(starterMaterialClass("Articaine cartridges")).toBe("anaesthetics");
    expect(starterMaterialClass("Lidocaine cartridges")).toBe("anaesthetics");
    expect(starterMaterialClass("Mepivacaine cartridges")).toBe("anaesthetics");
    expect(starterMaterialClass("Nitrile gloves")).toBe("disposables");
    expect(starterMaterialClass("Alginate")).toBeNull();
  });
});
