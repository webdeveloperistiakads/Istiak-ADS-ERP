import { api } from "@/lib/api/client";
import { t } from "@/lib/i18n";
import { pdfSafe, type PdfContent } from "./pdf-content";

/** The small part of jsPDF this module draws with. Tests pass a recorder instead. */
export interface PdfTarget {
  setFont(name: string, style: string): unknown;
  setFontSize(size: number): unknown;
  setTextColor(red: number, green: number, blue: number): unknown;
  setDrawColor(red: number, green: number, blue: number): unknown;
  text(text: string | string[], x: number, y: number, options?: { align?: "left" | "right" }): unknown;
  splitTextToSize(text: string, width: number): string[];
  line(x1: number, y1: number, x2: number, y2: number): unknown;
  addImage(data: string, format: string, x: number, y: number, width: number, height: number): unknown;
  addPage(): unknown;
  setPage(page: number): unknown;
  getNumberOfPages(): number;
  internal: { pageSize: { getWidth(): number; getHeight(): number } };
}

// A4 in points, with room for the footer.
const MARGIN = 48;
const FOOTER_SPACE = 56;
const LINE = 15;
const LOGO_SIZE = 44;
const INDENT = 18;
const LABEL_WIDTH = 78;

/** Canvas uses the browser's shaping/fallback fonts for scripts outside Latin-1.
 * Those lines are embedded as images; Latin text remains selectable PDF text. */
function unicodeLines(text: string, width: number): { text: string; image: string; width: number }[] | null {
  if (!/[^\u0000-\u00ff]/.test(text) || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("phase8.reports.downloadFailed"));
  const font = '14px Inter, "Nirmala UI", sans-serif';
  context.font = font;
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(paragraph);
    for (const { segment: char } of segments) {
      if (line && context.measureText(line + char).width > (width * 4) / 3) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
    lines.push(line || " ");
  }
  return lines.map((line) => {
    context.font = font;
    const pixels = Math.ceil(context.measureText(line).width) + 4;
    canvas.width = pixels * 2;
    canvas.height = 44;
    context.scale(2, 2);
    context.font = font;
    context.fillStyle = "#141c2d";
    context.fillText(line, 0, 16);
    return { text: line, image: canvas.toDataURL("image/png"), width: (pixels * 3) / 4 };
  });
}

/** Draws the report: logo and company at the top, then the details, sections and a footer on every page. */
export function drawPdf(pdf: PdfTarget, content: PdfContent, logo?: string) {
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const textWidth = width - MARGIN * 2;
  let y = MARGIN;

  /** Starts a new page when the next `needed` points would run into the footer. */
  const room = (needed: number) => {
    if (y + needed <= height - FOOTER_SPACE) return;
    pdf.addPage();
    y = MARGIN;
  };

  const write = (text: string, x: number, indentWidth: number) => {
    const raster = unicodeLines(text, indentWidth);
    if (raster) {
      for (const line of raster) {
        room(LINE);
        pdf.addImage(line.image, "PNG", x, y - 12, line.width, 16.5);
        y += LINE;
      }
      return;
    }
    for (const line of pdf.splitTextToSize(text, indentWidth)) {
      room(LINE);
      pdf.text(line, x, y);
      y += LINE;
    }
  };

  if (logo) pdf.addImage(logo, "PNG", MARGIN, y, LOGO_SIZE, LOGO_SIZE);
  const headingX = logo ? MARGIN + LOGO_SIZE + 12 : MARGIN;
  pdf.setTextColor(11, 26, 55);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.text(content.company, headingX, y + 18);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(12);
  pdf.setTextColor(71, 90, 122);
  pdf.text(content.title, headingX, y + 36);
  y += LOGO_SIZE + 14;
  pdf.setDrawColor(71, 172, 228);
  pdf.line(MARGIN, y, width - MARGIN, y);
  y += 22;

  pdf.setFontSize(10.5);
  for (const [label, value] of content.meta) {
    room(LINE);
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(71, 90, 122);
    pdf.text(label, MARGIN, y);
    pdf.setFont("helvetica", "normal");
    pdf.setTextColor(20, 28, 45);
    write(value, MARGIN + LABEL_WIDTH, textWidth - LABEL_WIDTH);
  }

  for (const section of content.sections) {
    y += 10;
    room(LINE * 2 + 6);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(11, 26, 55);
    pdf.text(section.heading, MARGIN, y);
    y += LINE + 3;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10.5);

    if (!section.lines.length) {
      pdf.setTextColor(110, 122, 145);
      write(section.empty, MARGIN, textWidth);
      continue;
    }
    pdf.setTextColor(20, 28, 45);
    section.lines.forEach((line, index) => {
      if (section.kind === "plain") {
        write(line, MARGIN, textWidth);
        return;
      }
      room(LINE);
      pdf.text(`${index + 1}.`, MARGIN, y);
      write(line, MARGIN + INDENT, textWidth - INDENT);
    });
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(110, 122, 145);
    pdf.setDrawColor(210, 218, 230);
    pdf.line(MARGIN, height - 40, width - MARGIN, height - 40);
    pdf.text(content.footer, MARGIN, height - 26);
    pdf.text(t("phase8.reports.pdf.page", { page, pages }), width - MARGIN, height - 26, { align: "right" });
  }
}

/** The uploaded company logo (else the built-in one) as a data URL, or undefined. */
async function loadLogo(url: string | null): Promise<string | undefined> {
  try {
    const response = await fetch(url ?? "/logo-256.png", { credentials: "include" });
    if (!response.ok) return url ? loadLogo(null) : undefined;
    const blob = await response.blob();
    if (blob.type !== "image/png") return await toPngDataUrl(blob); // jsPDF draws PNG
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

/** JPEG/WEBP logos are redrawn once as PNG so jsPDF can embed them unchanged in look. */
async function toPngDataUrl(blob: Blob): Promise<string | undefined> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.toDataURL("image/png");
}

/** The current company name + logo URL; the built-in branding when it cannot be read. */
async function currentBranding() {
  try {
    return await api.branding.get();
  } catch {
    return null;
  }
}

/**
 * Builds the PDF with jsPDF and downloads it in one step. jsPDF is loaded
 * here, on demand, so it is never part of a page's first bundle. Call this
 * from a click handler.
 */
export async function downloadPdf(content: PdfContent): Promise<void> {
  const branding = await currentBranding();
  const [{ jsPDF }, logo] = await Promise.all([import("jspdf"), loadLogo(branding?.logoUrl ?? null)]);
  await document.fonts.ready;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const company = branding?.companyName ? pdfSafe(branding.companyName) : content.company;
  drawPdf(pdf as unknown as PdfTarget, { ...content, company }, logo);
  // Use the browser download path directly; FileSaver's environment detection
  // can select a no-op implementation in a bundled static export.
  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = content.fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
