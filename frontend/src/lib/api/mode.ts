/** Real HTTP adapter is the default; mock data is used only when explicitly enabled in development. */
export const apiMode =
  process.env.NODE_ENV === "production"
    ? "http"
    : process.env.NEXT_PUBLIC_API_MODE?.trim().toLowerCase() === "mock"
      ? "mock"
      : "http";

export const isMockMode = apiMode === "mock";

if (apiMode !== "mock" && apiMode !== "http") {
  throw new Error(`NEXT_PUBLIC_API_MODE="${apiMode}" is not supported. Use "mock" or "http".`);
}

export function demoLoginsVisible(
  mode: string | undefined,
  showFlag: string | undefined,
  environment = process.env.NODE_ENV,
): boolean {
  return (
    environment !== "production" &&
    (mode ?? "").trim().toLowerCase() === "mock" &&
    (showFlag ?? "").trim().toLowerCase() !== "false"
  );
}
