import { expect, test, afterAll } from "bun:test";
import {
  readFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  create,
  build,
  validateRelease,
  header,
  settings,
} from "../src/project.ts";
import { assetURL, listing, verifyVersion } from "../src/release.ts";

const start = process.cwd();
const workspace = mkdtempSync(join(tmpdir(), "kw-tests-"));
process.chdir(workspace);
afterAll(() => {
  process.chdir(start);
  rmSync(workspace, { recursive: true, force: true });
});

test("create is scoped, repeatable and refuses overwrites", () => {
  expect(() => create("../escape")).toThrow();
  create("first-script");
  expect(() => create("first-script")).toThrow();
  expect(existsSync("first-script/AGENTS.md")).toBe(true);
});
test("metadata and release boundaries", async () => {
  process.chdir(join(workspace, "first-script"));
  const { meta, version } = settings();
  expect(() =>
    header(
      { ...meta, name: "unsafe\n// @grant GM_download" },
      version,
      "release",
    ),
  ).toThrow();
  expect(() => header({ ...meta, match: [] }, version, "dev")).toThrow();
  expect(() => validateRelease("a".repeat(2000001))).toThrow();
  expect(() => validateRelease("// @require file:///dev.js")).toThrow();
  const dev = await build("dev");
  expect(dev.code).toContain(dev.marker);
  expect((await build("dev")).id).toBe(dev.id);
  const fixture = await build("test", ".kw/test");
  expect(fixture.code).toContain("http://127.0.0.1/*");
  expect(fixture.code).not.toContain("https://example.com/*");
  const release = await build("release");
  expect(release.code.startsWith("// ==UserScript==")).toBe(true);
  expect(release.code).not.toContain(dev.marker);
  expect(release.code).not.toContain("@updateURL");
  expect(release.code).toContain("Highlight");
  writeFileSync("src/index.ts", "const broken = ;");
  await expect(build("dev")).rejects.toThrow();
  expect(readFileSync(dev.file, "utf8")).toBe(dev.code);
});
test("sync links and verification reject mistaken destinations", async () => {
  expect(assetURL("owner/project", "my-script")).toBe(
    "https://github.com/owner/project/releases/latest/download/my-script.user.js",
  );
  expect(() => assetURL("owner/repo/x", "name")).toThrow();
  expect(() => listing("123?foo")).toThrow();
  const get = (async () =>
    Response.json({ id: 123, version: "0.1.0" })) as unknown as typeof fetch;
  expect((await verifyVersion("123", "0.1.0", get)).url).toBe(listing("123"));
  await expect(verifyVersion("123", "0.2.0", get)).rejects.toThrow();
  await expect(verifyVersion("456", "0.1.0", get)).rejects.toThrow();
});
