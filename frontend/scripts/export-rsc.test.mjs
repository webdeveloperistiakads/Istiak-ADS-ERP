import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "vitest";
import { addRscAliases } from "./export-rsc.mjs";

const fixtures = [];
function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), "istiak-rsc-test-"));
  fixtures.push(root);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}
afterEach(() => fixtures.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

test("serves the router's dotted segment filename beside its page", () => {
  const root = fixture({ "admin/roles/__next.!group/admin/roles/__PAGE__.txt": "RSC payload" });
  expect(addRscAliases(root)).toBe(1);
  expect(readFileSync(path.join(root, "admin/roles/__next.!group.admin.roles.__PAGE__.txt"), "utf8")).toBe(
    "RSC payload",
  );
  expect(existsSync(path.join(root, "admin/roles/__next.!group/admin/roles/__PAGE__.txt"))).toBe(true);
});

test("leaves existing flat exports and unrelated nested files unchanged", () => {
  const root = fixture({ "login/__next._tree.txt": "tree", "assets/nested/file.txt": "asset" });
  expect(addRscAliases(root)).toBe(0);
  expect(readFileSync(path.join(root, "login/__next._tree.txt"), "utf8")).toBe("tree");
  expect(existsSync(path.join(root, "assets.nested.file.txt"))).toBe(false);
});

test("repeated runs refresh aliases without creating additional files", () => {
  const root = fixture({ "me/tasks/__next.!group/me/tasks/__PAGE__.txt": "first" });
  addRscAliases(root);
  writeFileSync(path.join(root, "me/tasks/__next.!group/me/tasks/__PAGE__.txt"), "updated");
  expect(addRscAliases(root)).toBe(1);
  expect(readFileSync(path.join(root, "me/tasks/__next.!group.me.tasks.__PAGE__.txt"), "utf8")).toBe(
    "updated",
  );
});
