"use client";

import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

/// `margin` is the top and bottom of a report card page and `marginX` the left and right: 9/10 of it. All four were made a little smaller on 2026-12-09 (maintainer: from 8 and 7.2 mm).
const A4_PORTRAIT = { width: 210, height: 297, margin: 7, marginX: 6.3 } as const;

/// The sheet used when a card no longer fits one A4 page (task 0171): foolscap, also called F4. It is as wide as A4 (210 mm), so the card is drawn at exactly the same size and only the length
/// differs (330 mm instead of 297); every school printer with a legal or foolscap tray takes it, and an A4-only printer scales it down. Used only when one A4 page cannot hold the card and one
/// foolscap page can; a longer card is cut between rows over A4 pages, as before.
const FOOLSCAP_PORTRAIT = { width: 210, height: 330 } as const;
/// US Legal (8.5 x 14 in), the next sheet after foolscap (task 0171, maintainer asked for it): 6 mm wider and 26 mm longer than foolscap, and in the paper tray of nearly every office printer. It is
/// wider than A4, so the card is drawn as wide as the same side margins allow (3% larger than on A4) instead of leaving wider margins; an A4 or foolscap printer scales the page down.
const LEGAL_PORTRAIT = { width: 216, height: 356 } as const;
/// The sheets a card is tried on, smallest first: it takes the first that holds it on one page.
const SHEETS = [A4_PORTRAIT, FOOLSCAP_PORTRAIT, LEGAL_PORTRAIT] as const;
/// A card at most this much longer than a sheet's printable height is drawn that much smaller to fit it. Drawing it smaller makes the left and right margins grow with it (a card shrunk by 15%
/// has margins twice as wide; 3% already adds 2 mm), and the maintainer wants the same margins on every sheet. So this is only rounding room (it was 1.15 when A4 was the only sheet, task 0165):
/// a card that is longer takes the larger sheet, or flows onto a second page (task 0171).
const FIT_TOLERANCE = 1.005;
/// The least top and bottom margin a card page is squeezed to when the card is only a little too tall for the normal one (task 0171, maintainer: "adjust the margin if content too long, not too much
/// to disrupt printing"). Office printers cannot print the outer 3 to 4.2 mm of a sheet, and the card has its own white border inside the page margin, so 5 mm clips nothing. The left and right
/// margins never change, so a squeezed page looks the same as the others. A card that needs more than this takes the next sheet.
const MIN_MARGIN = 5;

export function safePdfFilename(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  const base = clean || "document";
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

async function waitForAssets(elements: readonly HTMLElement[]) {
  if (typeof document !== "undefined" && "fonts" in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font readiness rejects.
    }
  }
  const images = elements.flatMap((el) => Array.from(el.querySelectorAll("img")));
  await Promise.all(
    images.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        });
      }
      if (typeof img.decode === "function") {
        await img.decode().catch(() => {});
      }
    }),
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/// Where a page of a tall card may end without cutting through a row or through a block the card marks `data-pdf-keep` (its header, the trait tables, the comment boxes): the bottom of each
/// body row and of each such block, except those inside another block. In canvas pixels, from the top, sorted. (Task 0166: before this a long card was cut at a fixed height, mid-row.)
function safeBreaks(element: HTMLElement, pxPerCss: number): number[] {
  const top = element.getBoundingClientRect().top;
  const keeps = Array.from(element.querySelectorAll<HTMLElement>("[data-pdf-keep]")).map((e) => {
    const r = e.getBoundingClientRect();
    return [r.top - top, r.bottom - top] as const;
  });
  return Array.from(element.querySelectorAll<HTMLElement>("tbody tr, [data-pdf-keep]"))
    .map((e) => e.getBoundingClientRect().bottom - top)
    .filter((y) => !keeps.some(([a, b]) => y > a + 1 && y < b - 1))
    .map((y) => Math.round(y * pxPerCss))
    .sort((a, b) => a - b);
}

/// The page's content-security-policy nonce (the policy is `style-src 'self' 'nonce-…'`, a fresh nonce per response). html2canvas draws from a copy of the page and puts `<style>` elements in it; without
/// the nonce the browser blocks each one and logs "Applying inline style violates the following Content Security Policy" (maintainer 2026-12-09, seen on every PDF download). Next stamps the nonce on its own
/// scripts, and a script's `nonce` property still returns it (the attribute itself is hidden from the page). Nothing is read from the user's data, and nothing is sent anywhere: the value is handed to the
/// library running in this same page. Only a value shaped like a nonce is passed on, so a missing or odd one just means the old behaviour.
function pageCspNonce(): string | undefined {
  try {
    const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
    return nonce && nonce.length >= 16 && /^[A-Za-z0-9+/=_-]+$/.test(nonce) ? nonce : undefined;
  } catch {
    return undefined;
  }
}

async function capturePng(element: HTMLElement): Promise<{ dataUrl: string; width: number; height: number; breaks: number[] }> {
  const cssWidth = element.getBoundingClientRect().width;
  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: "#ffffff",
    useCORS: true,
    logging: false,
    cspNonce: pageCspNonce(),
    ignoreElements: (el) => el.classList.contains("print:hidden"),
  });
  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: canvas.width,
    height: canvas.height,
    breaks: cssWidth > 0 ? safeBreaks(element, canvas.width / cssWidth) : [],
  };
}

/// The width a report card has on a large screen: its own largest width, A4's 210 mm (the card is `max-w-[210mm]`).
const CARD_FULL_WIDTH_PX = 794;

/// The card as the PDF should show it, whatever the screen the person is on (task 0173, maintainer 2026-12-09: "the download on mobile remains the same as large screens"). The card on a phone is
/// laid out for a phone (one column, wrapped facts), and drawing THAT onto the page gave a phone's card in the PDF. So the PDF is drawn from a copy of the card laid out at the full width: the
/// copy stands out of sight (far to the left, where it adds nothing to the page's width and cannot be scrolled to) for the moment the picture takes, then it is removed. Its width is set through
/// the style object, which the page's content security policy allows (an inline style attribute is not).
async function captureAtFullWidth(element: HTMLElement): Promise<Awaited<ReturnType<typeof capturePng>>> {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "absolute";
  host.style.top = "0";
  host.style.left = "-100000px";
  host.style.width = `${CARD_FULL_WIDTH_PX}px`;
  host.style.pointerEvents = "none";
  const copy = element.cloneNode(true) as HTMLElement;
  // What is only for the screen (a "swipe to see more" sentence shown on a phone) takes no room in the file: it would also move the lines a long card may be cut at.
  copy.querySelectorAll("[data-screen-only]").forEach((node) => node.remove());
  host.appendChild(copy);
  document.body.appendChild(host);
  try {
    await waitForAssets([copy]);
    return await capturePng(copy);
  } finally {
    host.remove();
  }
}

async function appendReportCardToPdf(pdf: jsPDF, element: HTMLElement, isFirstPage: boolean): Promise<void> {
  const { dataUrl, width, height, breaks } = await captureAtFullWidth(element);
  const contentW = A4_PORTRAIT.width - A4_PORTRAIT.marginX * 2;
  const contentH = A4_PORTRAIT.height - A4_PORTRAIT.margin * 2;

  // One page on the smallest sheet that holds the card: A4, else foolscap, else Legal. The card is drawn as wide as the sheet allows inside the same left and right margin, so a Legal page
  // carries it a little larger and its height there is scaled with it. A card that is a little too tall for the normal top and bottom margin is let into a sheet by squeezing that margin,
  // down to MIN_MARGIN, before the next sheet is used.
  const sheet = SHEETS.find((s) => (height * (s.width - A4_PORTRAIT.marginX * 2)) / width <= (s.height - MIN_MARGIN * 2) * FIT_TOLERANCE);

  if (sheet) {
    if (sheet !== A4_PORTRAIT) {
      pdf.addPage([sheet.width, sheet.height], "portrait");
      if (isFirstPage) pdf.deletePage(1); // the document starts with an empty A4 page
    } else if (!isFirstPage) pdf.addPage("a4", "portrait");
    const scale = Math.min((sheet.width - A4_PORTRAIT.marginX * 2) / width, (sheet.height - MIN_MARGIN * 2) / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const x = (sheet.width - drawW) / 2;
    // The normal margin on top when there is room; when there is not, the room that is left shared equally between top and bottom (never under MIN_MARGIN).
    const y = Math.min(A4_PORTRAIT.margin, (sheet.height - drawH) / 2);
    pdf.addImage(dataUrl, "PNG", x, y, drawW, drawH, undefined, "FAST");
    return;
  }

  if (!isFirstPage) pdf.addPage("a4", "portrait");

  const sourceImg = await loadImage(dataUrl);
  const slicePxH = Math.floor((contentH * width) / contentW);
  let offsetY = 0;
  let page = 0;
  while (offsetY < height) {
    // End the page at the last safe line that still fills most of it; with none, at the full height.
    let end = Math.min(offsetY + slicePxH, height);
    if (end < height) {
      const safe = breaks.filter((b) => b > offsetY + slicePxH * 0.4 && b <= end);
      if (safe.length > 0) end = safe[safe.length - 1];
    }
    const partH = end - offsetY;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = partH;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, partH);
    ctx.drawImage(sourceImg, 0, offsetY, width, partH, 0, 0, width, partH);
    if (page > 0) pdf.addPage("a4", "portrait");
    const drawH = (partH * contentW) / width;
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", A4_PORTRAIT.marginX, A4_PORTRAIT.margin, contentW, drawH, undefined, "FAST");
    offsetY += partH;
    page += 1;
  }
}

/**
 * Exports a rendered report card element to a portrait A4 PDF file.
 * Single-page cards fit onto one A4 page, or one foolscap page (210 x 330 mm) or one US Legal page (216 x 356 mm) when the smaller sheet cannot hold them; unusually tall cards slice cleanly across A4 pages.
 */
export async function downloadReportCardPdf(element: HTMLElement, filename: string): Promise<void> {
  await waitForAssets([element]);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  await appendReportCardToPdf(pdf, element, true);
  pdf.save(safePdfFilename(filename));
}

/**
 * Exports multiple rendered report card elements into a single multi-page portrait A4 PDF file.
 */
export async function downloadBulkReportCardsPdf(elements: readonly HTMLElement[], filename: string): Promise<void> {
  if (elements.length === 0) return;
  await waitForAssets(elements);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  for (let i = 0; i < elements.length; i++) {
    await appendReportCardToPdf(pdf, elements[i], i === 0);
  }
  pdf.save(safePdfFilename(filename));
}

/// The landscape sheets a broadsheet page may be drawn on, smallest first (task 0173). A4 is used while the table can stay at 80% of its on-screen size or more; a wider table (many subjects) goes
/// on A3, which a school's printer may also scale down to A4 when it prints "fit to page". Margins are 6 mm all round, so the table has as much of the sheet as the printer's own margin allows.
const BROADSHEET_SHEETS = [
  { width: 297, height: 210 },
  { width: 420, height: 297 },
] as const;
const BROADSHEET_MARGIN = 6;
const BROADSHEET_MIN_SCALE = 0.8;
const MM_PER_CSS_PX = 25.4 / 96;

/**
 * Exports pre-paginated broadsheet page elements to a landscape PDF file: one sheet per page element, in order (several classes make one file). The elements are drawn at their own full width
 * (the page host does not cut them off), then each is fitted onto the smallest sheet that keeps the table at least 80% of its on-screen size.
 */
export async function downloadBroadsheetPdf(pageElements: readonly HTMLElement[], filename: string): Promise<void> {
  if (pageElements.length === 0) return;
  await waitForAssets(pageElements);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });

  for (let i = 0; i < pageElements.length; i++) {
    const { dataUrl, width, height } = await capturePng(pageElements[i]);
    // The picture is taken at twice the screen's size, so one of its pixels is half a CSS pixel.
    const fit = (sheet: (typeof BROADSHEET_SHEETS)[number]) =>
      Math.min((sheet.width - BROADSHEET_MARGIN * 2) / width, (sheet.height - BROADSHEET_MARGIN * 2) / height);
    const sheet =
      BROADSHEET_SHEETS.find((s) => (fit(s) * 2) / MM_PER_CSS_PX >= BROADSHEET_MIN_SCALE) ??
      BROADSHEET_SHEETS[BROADSHEET_SHEETS.length - 1];
    if (i === 0) {
      if (sheet !== BROADSHEET_SHEETS[0]) {
        pdf.addPage([sheet.width, sheet.height], "landscape");
        pdf.deletePage(1); // the document starts with an empty A4 page
      }
    } else {
      pdf.addPage([sheet.width, sheet.height], "landscape");
    }
    const scale = fit(sheet);
    const drawW = width * scale;
    const drawH = height * scale;
    pdf.addImage(dataUrl, "PNG", (sheet.width - drawW) / 2, BROADSHEET_MARGIN, drawW, drawH, undefined, "FAST");
  }

  pdf.save(safePdfFilename(filename));
}
