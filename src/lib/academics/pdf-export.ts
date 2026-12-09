"use client";

import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

/// `marginX` is the left and right margin of a report card page: 9/10 of the top and bottom one (maintainer, 2026-12-09).
const A4_PORTRAIT = { width: 210, height: 297, margin: 8, marginX: 7.2 } as const;
const A4_LANDSCAPE = { width: 297, height: 210, margin: 8 } as const;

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

async function capturePng(element: HTMLElement): Promise<{ dataUrl: string; width: number; height: number; breaks: number[] }> {
  const cssWidth = element.getBoundingClientRect().width;
  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: "#ffffff",
    useCORS: true,
    logging: false,
    ignoreElements: (el) => el.classList.contains("print:hidden"),
  });
  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: canvas.width,
    height: canvas.height,
    breaks: cssWidth > 0 ? safeBreaks(element, canvas.width / cssWidth) : [],
  };
}

async function appendReportCardToPdf(pdf: jsPDF, element: HTMLElement, isFirstPage: boolean): Promise<void> {
  const { dataUrl, width, height, breaks } = await capturePng(element);
  const contentW = A4_PORTRAIT.width - A4_PORTRAIT.marginX * 2;
  const contentH = A4_PORTRAIT.height - A4_PORTRAIT.margin * 2;
  const naturalPdfH = (height * contentW) / width;

  if (!isFirstPage) pdf.addPage("a4", "portrait");

  if (naturalPdfH <= contentH * 1.15) {
    const scale = Math.min(contentW / width, contentH / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const x = (A4_PORTRAIT.width - drawW) / 2;
    pdf.addImage(dataUrl, "PNG", x, A4_PORTRAIT.margin, drawW, drawH, undefined, "FAST");
    return;
  }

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
 * Single-page cards fit onto one A4 page; unusually tall cards slice cleanly across A4 pages.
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

/**
 * Exports pre-paginated broadsheet page elements to a landscape A4 PDF file.
 */
export async function downloadBroadsheetPdf(pageElements: readonly HTMLElement[], filename: string): Promise<void> {
  if (pageElements.length === 0) return;
  await waitForAssets(pageElements);
  const contentW = A4_LANDSCAPE.width - A4_LANDSCAPE.margin * 2;
  const contentH = A4_LANDSCAPE.height - A4_LANDSCAPE.margin * 2;
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });

  for (let i = 0; i < pageElements.length; i++) {
    if (i > 0) pdf.addPage("a4", "landscape");
    const { dataUrl, width, height } = await capturePng(pageElements[i]);
    const scale = Math.min(contentW / width, contentH / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const x = (A4_LANDSCAPE.width - drawW) / 2;
    pdf.addImage(dataUrl, "PNG", x, A4_LANDSCAPE.margin, drawW, drawH, undefined, "FAST");
  }

  pdf.save(safePdfFilename(filename));
}
