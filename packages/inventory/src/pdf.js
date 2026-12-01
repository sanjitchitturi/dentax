import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";

export function reportPdf(title, heads, data) {
  const page = new jsPDF({
    orientation: heads.length > 5 ? "landscape" : "portrait",
    unit: "mm",
  });
  page.setProperties({ title: "Dentax · " + title, creator: "Dentax" });
  page.setFont("helvetica", "bold");
  page.setFontSize(18);
  page.text("Dentax", 14, 18);
  page.setFontSize(12);
  page.text(title, 14, 26);
  autoTable(page, {
    head: [heads],
    body: data.map((row) => row.map((v) => String(v ?? ""))),
    startY: 33,
    styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [35, 35, 39] },
    alternateRowStyles: { fillColor: [245, 245, 246] },
    showHead: "everyPage",
    margin: { bottom: 18 },
  });
  const pages = page.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    page.setPage(i);
    page.setFontSize(9);
    page.text(i + " / " + pages, 14, page.internal.pageSize.getHeight() - 8);
  }
  return page;
}
