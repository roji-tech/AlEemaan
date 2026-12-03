"use client";

import { Button } from "@/components/ui/Button";
import { PrinterIcon } from "@/components/ui/icons";

/// Opens the browser's print dialog, where the person picks a printer or "Save as PDF".
export function PrintButton() {
  return (
    <Button onClick={() => window.print()}>
      <PrinterIcon aria-hidden="true" className="h-4 w-4" />
      Print or save as PDF
    </Button>
  );
}
