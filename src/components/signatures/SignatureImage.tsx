import { heightClass, type CardSignature, type SignatureKind } from "@/lib/signatures/rules";

// One signature or the stamp as a report card draws it (task 0146): at the school's chosen height, never wider or taller than its box (task 0171: the signing zone on a card has a fixed height). The address is a data: one that came inside the card.

const ALT: Record<SignatureKind, string> = {
  PRINCIPAL: "Principal's signature",
  STAMP: "School stamp",
  TEACHER: "Class teacher's signature",
};

export function SignatureImage({ kind, signature }: { kind: SignatureKind; signature: CardSignature }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a data: address inside the card; there is nothing for the image optimiser to fetch
    <img
      src={signature.src}
      alt={ALT[kind]}
      className={`${heightClass(kind, signature.size)} max-h-full w-auto max-w-full min-w-0 object-contain [print-color-adjust:exact]`}
    />
  );
}
