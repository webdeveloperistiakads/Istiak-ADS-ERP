import { t } from "@/lib/i18n";

/** Same rules as the server (backend/core/branding.py): checked here first for a quick answer. */
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_MIN_SIDE = 256;
export const LOGO_MAX_SIDE = 4096;

/** The rule a file breaks, judged on type, size and pixel size; null when it is fine. */
export function logoRuleProblem(file: { type: string; size: number }, width?: number, height?: number) {
  if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return t("adminC.logoType");
  if (file.size > LOGO_MAX_BYTES) return t("adminC.logoSize");
  if (width === undefined || height === undefined) return null;
  if (width !== height) return t("adminC.logoSquare");
  if (width < LOGO_MIN_SIDE || width > LOGO_MAX_SIDE) return t("adminC.logoPixels");
  return null;
}

/** Reads the image's real pixel size in the browser, then applies every rule. */
export async function logoFileProblem(file: File): Promise<string | null> {
  const early = logoRuleProblem(file);
  if (early) return early;
  try {
    const bitmap = await createImageBitmap(file);
    const problem = logoRuleProblem(file, bitmap.width, bitmap.height);
    bitmap.close();
    return problem;
  } catch {
    return t("adminC.logoType"); // not a readable image
  }
}
