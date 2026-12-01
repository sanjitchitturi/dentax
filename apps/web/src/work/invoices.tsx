import { useEffect, useState, type FormEvent } from "react";
import { EmptyState, Field, Pill, Sheet, Type } from "../ui";
import { formatInstant, formatMinor } from "../site/format";
import { api, messageOf, resourcePath } from "./api";
import { sessionCan, useWords } from "./access";
import { BillMeter } from "./bill-meter";
import { Notice, SelectField } from "./fields";
import {
  civilToday,
  loadCatalog,
  loadDeliveries,
  loadInvoices,
  loadLots,
  parseInvoicePayload,
  previewInvoice,
  type CatalogItem,
  type Delivery,
  type LotItem,
  type SupplierInvoice,
} from "./clinic";
import { parseMajor } from "./money";
import { useClinical } from "./offline";
import { useWork } from "./session";
import { parseSuppliers, type SupplierRecord } from "./types";

export function InvoicesPage() {
  const { workspace } = useWork();
  const words = useWords();
  const { revision, bump, noteReachable, reportFailure } = useClinical();
  const [invoices, setInvoices] = useState<SupplierInvoice[] | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [lots, setLots] = useState<LotItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [deliveryId, setDeliveryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [printed, setPrinted] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (workspace === null) return;
    let live = true;
    Promise.all([
      loadInvoices(),
      loadDeliveries(),
      loadCatalog(),
      loadLots(civilToday()),
      api<unknown>("/api/suppliers").then(parseSuppliers),
    ])
      .then(
        ([
          nextInvoices,
          nextDeliveries,
          nextCatalog,
          nextLots,
          nextSuppliers,
        ]) => {
          if (!live) return;
          setInvoices(nextInvoices);
          setDeliveries(nextDeliveries);
          setCatalog(nextCatalog);
          setLots(nextLots);
          setSuppliers(nextSuppliers);
          setError(null);
          noteReachable();
        },
      )
      .catch((caught: unknown) => {
        if (!live) return;
        reportFailure(caught);
        setError(messageOf(caught));
      });
    return () => {
      live = false;
    };
  }, [workspace, revision, noteReachable, reportFailure]);

  if (workspace === null || workspace.session.staff === null) return null;
  if (!sessionCan(workspace.session, workspace.roles, "purchase.list")) {
    return (
      <EmptyState
        title="Invoices are hidden"
        description="This role cannot list purchases."
      />
    );
  }
  if (invoices === null && error === null)
    return <Type variant="body">Loading invoices.</Type>;
  if (invoices === null)
    return (
      <EmptyState
        title="Invoices did not load"
        description={error ?? "The practice API did not respond."}
      />
    );

  const practice = workspace.practice;
  const invoiced = new Set(invoices.map((invoice) => invoice.deliveryId));
  const openDeliveries = deliveries.filter(
    (delivery) => !invoiced.has(delivery.id),
  );
  const selected =
    deliveries.find((delivery) => delivery.id === deliveryId) ?? null;
  const printedMinor = parseMajor(printed, practice.minorUnitExponent);
  const preview =
    selected !== null && printedMinor !== null
      ? previewInvoice(selected, printedMinor, practice.billToleranceMinor)
      : null;

  function chooseDelivery(id: string) {
    setDeliveryId(id);
    const delivery = deliveries.find((item) => item.id === id);
    if (delivery?.supplierId) setSupplierId(delivery.supplierId);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (
      selected === null ||
      supplierId === "" ||
      reference.trim() === "" ||
      printedMinor === null
    ) {
      setError(
        "Choose the delivery, the supplier, a reference, and the printed total.",
      );
      return;
    }
    setBusy(true);
    setError(null);
    void api<unknown>("/api/invoices", {
      method: "POST",
      body: {
        supplierId,
        deliveryId: selected.id,
        reference: reference.trim(),
        printedMinor,
      },
    })
      .then(parseInvoicePayload)
      .then(() => {
        setReference("");
        setPrinted("");
        setDeliveryId("");
        noteReachable();
        bump();
      })
      .catch((caught: unknown) => setError(messageOf(caught)))
      .finally(() => setBusy(false));
  }

  return (
    <div className="grid gap-6">
      <div>
        <Type as="h1" variant="title">
          Invoices
        </Type>
        <Type variant="body" tone="secondary">
          The printed supplier total is compared with the delivery line totals.
          Acceptance is recorded on the practice file.
        </Type>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <Sheet className="grid gap-4 p-6">
        <form className="grid gap-4" onSubmit={submit}>
          <SelectField
            label="Delivery"
            value={deliveryId}
            onChange={(event) => chooseDelivery(event.target.value)}
          >
            <option value="">Choose</option>
            {openDeliveries.map((delivery) => (
              <option key={delivery.id} value={delivery.id}>
                {supplierName(suppliers, delivery.supplierId, words.supplier)} ·{" "}
                {formatInstant(delivery.createdAt)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={words.supplier}
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
          >
            <option value="">Choose</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </SelectField>
          <Field
            label="Reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
          <Field
            label={`Printed total (${practice.currency})`}
            inputMode="decimal"
            value={printed}
            onChange={(event) => setPrinted(event.target.value)}
          />
          <Pill type="submit" disabled={busy || openDeliveries.length === 0}>
            Record invoice
          </Pill>
        </form>
        {selected ? (
          <LineMatch
            delivery={selected}
            catalog={catalog}
            lots={lots}
            currency={practice.currency}
            lotWord={words.lot}
          />
        ) : null}
        {preview ? (
          <BillMeter
            currency={practice.currency}
            computedMinor={preview.computedMinor}
            printedMinor={preview.printedMinor}
            toleranceMinor={preview.toleranceMinor}
            absoluteGapMinor={preview.absoluteGapMinor}
            insideTolerance={preview.insideTolerance}
          />
        ) : (
          <Type variant="caption">
            Choose a delivery and enter the printed total to compare it.
          </Type>
        )}
      </Sheet>
      <div className="grid gap-3">
        {invoices.length === 0 ? <EmptyState title="No invoices yet" /> : null}
        {[...invoices].reverse().map((invoice) => (
          <Sheet key={invoice.id} className="grid gap-3 p-6">
            <Type variant="label">{invoice.reference}</Type>
            <Type variant="caption">
              {supplierName(suppliers, invoice.supplierId, words.supplier)} ·{" "}
              {formatInstant(invoice.createdAt)}
              {invoice.accepted ? " · Accepted" : " · Not accepted"}
              {invoice.acceptedAt
                ? ` · ${formatInstant(invoice.acceptedAt)}`
                : ""}
            </Type>
            <LineMatch
              delivery={{ lines: invoice.lines }}
              catalog={catalog}
              lots={lots}
              currency={practice.currency}
              lotWord={words.lot}
            />
            <BillMeter
              currency={practice.currency}
              computedMinor={invoice.computedMinor}
              printedMinor={invoice.printedMinor}
              toleranceMinor={invoice.toleranceMinor}
              absoluteGapMinor={invoice.absoluteGapMinor}
              insideTolerance={invoice.insideTolerance}
            />
            {invoice.accepted ? null : (
              <Pill
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void api<unknown>(
                    `${resourcePath("/api/invoices", invoice.id)}/accept`,
                    { method: "POST" },
                  )
                    .then(() => {
                      noteReachable();
                      bump();
                    })
                    .catch((caught: unknown) => setError(messageOf(caught)))
                    .finally(() => setBusy(false));
                }}
              >
                Mark accepted
              </Pill>
            )}
          </Sheet>
        ))}
      </div>
    </div>
  );
}

function LineMatch({
  delivery,
  catalog,
  lots,
  currency,
  lotWord,
}: {
  delivery: { lines: Delivery["lines"] };
  catalog: readonly CatalogItem[];
  lots: readonly LotItem[];
  currency: string;
  lotWord: string;
}) {
  return (
    <div className="grid gap-2">
      <Type variant="label">Line match</Type>
      {delivery.lines.map((line) => {
        const item = catalog.find((entry) => entry.id === line.catalogItemId);
        const lot = lots.find((entry) => entry.id === line.lotId);
        return (
          <div
            key={line.id}
            className="grid gap-1 border-t border-hairline pt-3"
          >
            <Type variant="body">{item?.name ?? "Material"}</Type>
            <Type variant="caption">
              {String(line.buyPacks)} packs · {String(line.clinicalUnits)}{" "}
              {item?.clinicalUnit ?? "units"}
              {lot ? ` · ${lotWord} ${lot.lotCode}` : ""}
            </Type>
            <Type variant="mono">
              Net {formatMinor(line.netMinor, currency)} · Tax{" "}
              {formatMinor(line.taxMinor, currency)} · Line{" "}
              {formatMinor(line.totalMinor, currency)}
            </Type>
          </div>
        );
      })}
    </div>
  );
}

function supplierName(
  suppliers: readonly SupplierRecord[],
  supplierId: string | null,
  fallback: string,
): string {
  if (supplierId === null) return fallback;
  return (
    suppliers.find((supplier) => supplier.id === supplierId)?.name ?? fallback
  );
}
