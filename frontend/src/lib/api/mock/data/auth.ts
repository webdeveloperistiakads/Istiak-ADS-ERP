import type { TwoFactorSetup } from "@/types";

// Values copied from the design PDF (2FA setup and Backup codes screens). Mock only.
export const twoFactorSetup: TwoFactorSetup = {
  setupKey: "JBSW Y3DP EHPK 3PXP",
  otpauthUri: "otpauth://totp/Istiak%20Ads%20Management?secret=JBSWY3DPEHPK3PXP&issuer=Istiak%20Ads",
};

// Eight codes (owner decision, Phase 8). Each works once per account.
export const backupCodes = [
  "4K7Q-9MZ2",
  "T8XD-3PLN",
  "H2VC-6RWE",
  "Q9BN-1YKF",
  "M5JS-8GTA",
  "W3EP-7UHD",
  "Z6LR-2CXV",
  "F1NG-4QSB",
];
