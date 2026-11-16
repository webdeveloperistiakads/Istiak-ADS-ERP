import { copyFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Windows exports segment payloads as directories; the router requests dotted filenames. */
export function addRscAliases(directory) {
  let count = 0;
  function visit(current, segmentRoot) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const source = path.join(current, entry.name);
      const root = segmentRoot ?? (entry.isDirectory() && entry.name.startsWith("__next.") ? current : null);
      if (entry.isDirectory()) {
        visit(source, root);
      } else if (root && entry.name.endsWith(".txt")) {
        const alias = path.join(root, path.relative(root, source).split(path.sep).join("."));
        copyFileSync(source, alias);
        count++;
      }
    }
  }
  visit(directory, null);
  return count;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = fileURLToPath(new URL("../out/", import.meta.url));
  console.log(`Static export: added ${addRscAliases(directory)} RSC segment aliases.`);
}
