import type { PracticeWords } from "./labels";

const movements = new Set([
  "delivery.posted",
  "dispense.posted",
  "dispense.undone",
  "lot.quarantined",
  "transfer.moved",
  "transfer.sent",
  "transfer.received",
  "purchase_order.received",
]);

export function isMovement(action: string): boolean {
  return movements.has(action);
}

export function actionText(action: string, words: PracticeWords): string {
  if (action === "dispense.posted") return words.action;
  if (action === "dispense.undone") return `${words.action} undone`;
  if (action === "delivery.posted") return "Delivery posted";
  if (action === "lot.quarantined") return `${words.lot} quarantined`;
  if (action === "transfer.moved")
    return `Moved between ${words.rooms.toLowerCase()}`;
  if (action === "transfer.sent") return "Sent to another practice";
  if (action === "transfer.received") return "Received from another practice";
  if (action === "purchase_order.received") return "Purchase order received";
  return action.replaceAll(".", " ").replaceAll("_", " ");
}
