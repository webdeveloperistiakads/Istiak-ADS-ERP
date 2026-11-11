/** Password policy from the design: 8+ characters, 1 uppercase, 1 number, 1 symbol. */
export const passwordRules = [
  { id: "length", test: (password: string) => password.length >= 8 },
  { id: "uppercase", test: (password: string) => /[A-Z]/.test(password) },
  { id: "number", test: (password: string) => /\d/.test(password) },
  { id: "symbol", test: (password: string) => /[^A-Za-z0-9\s]/.test(password) },
] as const;

export type PasswordRuleId = (typeof passwordRules)[number]["id"];

export function checkPassword(password: string): Record<PasswordRuleId, boolean> {
  return Object.fromEntries(passwordRules.map((rule) => [rule.id, rule.test(password)])) as Record<
    PasswordRuleId,
    boolean
  >;
}

/** Number of rules met, 0–4. Drives the four-bar strength meter. */
export function passwordStrength(password: string): number {
  return passwordRules.filter((rule) => rule.test(password)).length;
}

export function isPasswordValid(password: string): boolean {
  return passwordStrength(password) === passwordRules.length;
}
