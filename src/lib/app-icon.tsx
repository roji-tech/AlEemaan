import { LOGO_ICON } from "@/lib/brand-icon";
import { SCHOOL } from "@/schools";

/// The picture in the middle of a generated app icon (`src/app/icon.tsx`, `src/app/apple-icon.tsx`, `src/app/pwa-icons`): the school's logo at the width asked for or, until the school has given a logo,
/// its initials in the brand's green (task 0196). Drawn by `ImageResponse`, so the styles are inline.
export function AppIconMark({ width }: { width: number }) {
  if (!LOGO_ICON)
    return <div style={{ display: "flex", color: "#2a7f4f", fontSize: Math.round(width * 0.7), lineHeight: 1 }}>{SCHOOL.initials}</div>;
  // eslint-disable-next-line @next/next/no-img-element -- drawn by the image generator, not shown in a page
  return <img src={LOGO_ICON.dataUri} width={width} height={Math.round(width / LOGO_ICON.aspect)} alt="" />;
}
