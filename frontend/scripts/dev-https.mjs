// HTTPS dev server for testing on other devices (microphone/voice typing need HTTPS).
//
//   npm run dev:https      -> https://<this PC's LAN IP>:3443 and https://localhost:3443
//
// Creates a local development CA and a certificate for localhost + every LAN IPv4 address in
// frontend/certificates/ (git-ignored), regenerating it when the IP list changes. Install
// certificates/dev-ca.crt as a trusted root on another device to remove the browser warning.
// Runs next dev with its own build folder so it can run next to the plain `npm run dev`.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "certificates");
const port = process.env.HTTPS_PORT ?? "3443";
const file = (name) => join(dir, name);

const ips = Object.values(networkInterfaces())
  .flat()
  .filter((net) => net && net.family === "IPv4" && !net.internal && !net.address.startsWith("169.254."))
  .map((net) => net.address)
  .sort();
const altNames = ["DNS:localhost", "IP:127.0.0.1", ...ips.map((ip) => `IP:${ip}`)].join(",");

function findOpenssl() {
  const candidates = [
    "openssl",
    "C:\\Program Files\\Git\\usr\\bin\\openssl.exe",
    "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe",
  ];
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["version"], { stdio: "ignore" });
      return candidate;
    } catch {
      // try the next location
    }
  }
  throw new Error("OpenSSL was not found. Install Git for Windows or add openssl to PATH.");
}

function ensureCertificates() {
  mkdirSync(dir, { recursive: true });
  const stamp = file("alt-names.txt");
  const current = existsSync(stamp) ? readFileSync(stamp, "utf8") : "";
  if (current === altNames && existsSync(file("dev-cert.pem")) && existsSync(file("dev-key.pem"))) return;

  const openssl = findOpenssl();
  const run = (args) => execFileSync(openssl, args, { stdio: "ignore" });
  if (!existsSync(file("dev-ca.crt")) || !existsSync(file("dev-ca.key"))) {
    run(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "825", "-sha256",
      "-subj", "/CN=Istiak ERP Local Dev CA", "-keyout", file("dev-ca.key"), "-out", file("dev-ca.crt"),
      "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
  }
  writeFileSync(file("leaf.ext"), [
    "basicConstraints=CA:FALSE",
    "keyUsage=critical,digitalSignature,keyEncipherment",
    "extendedKeyUsage=serverAuth",
    `subjectAltName=${altNames}`,
    "",
  ].join("\n"));
  run(["req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=Istiak ERP dev server",
    "-keyout", file("dev-key.pem"), "-out", file("dev.csr")]);
  run(["x509", "-req", "-in", file("dev.csr"), "-CA", file("dev-ca.crt"), "-CAkey", file("dev-ca.key"),
    "-CAcreateserial", "-days", "397", "-sha256", "-extfile", file("leaf.ext"), "-out", file("dev-cert.pem")]);
  writeFileSync(stamp, altNames);
  console.log(`Created a dev certificate for ${altNames}`);
}

ensureCertificates();
for (const host of ["localhost", ...ips]) console.log(`  https://${host}:${port}`);

const next = spawn(
  process.execPath,
  [join(root, "node_modules", "next", "dist", "bin", "next"), "dev", "--port", port,
    "--experimental-https", "--experimental-https-key", file("dev-key.pem"),
    "--experimental-https-cert", file("dev-cert.pem")],
  { cwd: root, stdio: "inherit", env: { ...process.env, NEXT_DIST_DIR: process.env.NEXT_DIST_DIR ?? ".next-https" } },
);
next.on("exit", (code) => process.exit(code ?? 0));
