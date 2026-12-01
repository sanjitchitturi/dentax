import { operational } from "../src/model.js";

export function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    role: u.role,
    receive: !!u.receive,
    transfer: !!u.transfer,
    locations: u.allowed_locations || [],
  };
}
export function practiceView(s, u) {
  if (operational.includes(u.role)) return s;
  const allowed = new Set(u.allowed_locations || []);
  const visible = (room) => !allowed.size || allowed.has(room);
  const locations = s.locations.filter(visible);
  const lots = s.lots
    .filter((l) => visible(l.location))
    .map(({ cost, ...l }) => l);
  const lotIds = new Set(lots.map((l) => l.id));
  return {
    name: s.name,
    country: s.country,
    locale: s.locale,
    currency: s.currency,
    timeZone: s.timeZone,
    categories: s.categories || [],
    locations,
    lots,
    materials: s.materials.map(({ price, vat, otherSuppliers, ...m }) => m),
    orders: u.receive
      ? s.orders
          .filter((o) => ["Sent", "Part received"].includes(o.status))
          .map(
            ({
              id,
              number,
              material,
              supplier,
              qty,
              received,
              expected,
              status,
              packSize,
            }) => ({
              id,
              number,
              material,
              supplier,
              qty,
              received,
              expected,
              status,
              packSize,
            }),
          )
      : [],
    suppliers: u.receive
      ? s.suppliers.map(({ id, name }) => ({ id, name }))
      : [],
    recalls: (s.recalls || []).filter((r) =>
      lots.some((l) => l.material === r.material && l.batch === r.batch),
    ),
    counts:
      u.role === "Dental nurse"
        ? s.counts.filter((c) => lotIds.has(c.lot))
        : [],
    events: s.events
      .filter((e) => e.actorId === u.id && (!e.location || visible(e.location)))
      .map(
        ({
          id,
          type,
          material,
          qty,
          location,
          batch,
          actorId,
          staff,
          time,
          lot,
          detail,
          reverses,
        }) => ({
          id,
          type,
          material,
          qty,
          location,
          batch,
          actorId,
          staff,
          time,
          lot,
          detail: ["Receive", "Supplier credit"].includes(type) ? "" : detail,
          reverses,
        }),
      ),
    offers: [],
    discrepancies: [],
  };
}

export function assertMovementLocations(s, action, u) {
  const allowed = u.allowed_locations || [];
  if (operational.includes(u.role) || !allowed.length) return;
  const lotLocation = (id) => s.lots.find((l) => l.id === id)?.location;
  const locations = [
    action.source,
    action.location,
    action.destination,
    lotLocation(action.lot),
  ];
  for (const line of action.lines || [])
    locations.push(line.location, lotLocation(line.lot));
  if (action.event)
    locations.push(s.events.find((e) => e.id === action.event)?.location);
  if (locations.some((room) => room && !allowed.includes(room)))
    throw Error("Your account cannot use that location.");
}
