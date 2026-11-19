/** Mock data is a development tool; production always uses the HTTP adapter. */
export const apiMode =
  process.env.NODE_ENV === "production" ? "http" : (process.env.NEXT_PUBLIC_API_MODE ?? "mock");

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
    (mode ?? "mock").trim().toLowerCase() === "mock" &&
    (showFlag ?? "").trim().toLowerCase() !== "false"
  );
}
