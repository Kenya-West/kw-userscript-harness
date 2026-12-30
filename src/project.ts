import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import pkg from "../package.json";

export const root = resolve(import.meta.dir, "..");
export const hash = (s: string) =>
  createHash("sha256").update(s).digest("hex").slice(0, 16);
export const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));
export const save = (file: string, value: unknown) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");

export function create(name: string) {
  if (!/^[a-z0-9][a-z0-9_-]{0,100}$/.test(name))
    throw Error("Use a lowercase project name with letters, digits, - or _.");
  if (existsSync(name)) throw Error("Destination already exists: " + name);
  const dir = resolve(name);
  mkdirSync(dir);
  cpSync(join(root, "template"), dir, { recursive: true });
  const manifest = join(dir, "package.json");
  save(manifest, {
    ...json(manifest),
    name,
    devDependencies: { [pkg.name]: pkg.version },
  });
  const config = join(dir, "userscript.json");
  save(config, {
    ...json(config),
    name,
    namespace: "https://example.org/" + name,
  });
  writeFileSync(join(dir, ".gitignore"), "node_modules/\ndist/\n.kw/\n.env*\n");
  console.log(
    "Created " + name + ". Run: cd " + name + " && bun install && bun run dev",
  );
}

export type Mode = "dev" | "test" | "release";
export function settings() {
  const meta = json("userscript.json");
  const { name, version } = json("package.json");
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name) || !/^\d+(\.\d+){1,3}$/.test(version))
    throw Error(
      "Expected a lowercase package slug and a numeric dotted version.",
    );
  return { meta, slug: name as string, version: version as string };
}

export function header(
  meta: Record<string, unknown>,
  version: string,
  mode: Mode,
) {
  const lines = ["// ==UserScript=="];
  for (const key of ["name", "namespace", "description", "match"]) {
    if (!meta[key] || ![meta[key]].flat().length)
      throw Error("Missing @" + key);
  }
  const fields: Record<string, unknown> = { ...meta, version };
  if (mode === "test") {
    for (const k of ["include", "exclude", "exclude-match"]) delete fields[k];
    fields.match = ["http://127.0.0.1/*"];
  }
  if (mode !== "release") {
    fields.name += " [" + mode + "]";
    fields.namespace += "/" + mode;
    fields.downloadURL = fields.updateURL = "none";
  }
  for (const [key, v] of Object.entries(fields)) {
    if (!/^[a-zA-Z][\w:-]*$/.test(key))
      throw Error("Invalid metadata key " + key);
    for (const value of [v].flat()) {
      if (
        typeof value !== "string" ||
        !value.trim() ||
        /[\r\n\u2028\u2029]/.test(value)
      )
        throw Error("Expected a single line for @" + key);
      lines.push("// @" + key.padEnd(14) + " " + value);
    }
  }
  return [...lines, "// ==/UserScript=="].join("\n");
}

export function validateRelease(code: string) {
  if (Buffer.byteLength(code) > 2_000_000)
    throw Error("Build exceeds Greasy Fork's 2 MB limit.");
  if (
    /data-kw-build-|^\/\/\s*@(require|resource|updateURL|downloadURL)\s+.*(?:file:|https?:\/\/(?:localhost|127\.0\.0\.1)\b)/im.test(
      code,
    )
  )
    throw Error(
      "Development instrumentation or a local dependency in release.",
    );
}

export async function build(mode: Mode, output?: string) {
  const { meta, slug, version } = settings();
  const banner = header(meta, version, mode);
  const result = await Bun.build({
    entrypoints: [resolve("src/index.ts")],
    target: "browser",
    format: "iife",
    minify: false,
    sourcemap: "none",
    throw: false,
    plugins: [
      {
        name: "explicit-dependencies",
        setup(b) {
          b.onResolve({ filter: /^[^./]/ }, ({ path }) => {
            if (/^[A-Za-z]:[\\/]/.test(path)) return undefined;
            throw Error(
              "Declare third-party scripts via approved @require metadata or use a credited local module: " +
                path,
            );
          });
        },
      },
    ],
  });
  if (!result.success)
    throw Error(result.logs.map((l) => l.toString()).join("\n"));
  if (result.outputs.length !== 1)
    throw Error(
      "Expected one script. Inline assets with import attributes of type text.",
    );
  let code = banner + "\n\n" + (await result.outputs[0].text()) + "\n";
  const id = hash(code);
  const marker = "data-kw-build-" + hash(slug);
  if (mode === "release") validateRelease(code);
  else
    code += `(() => {
    const mark = () => document.documentElement.setAttribute("${marker}", "${id}");
    if (document.documentElement) mark();
    else document.addEventListener("DOMContentLoaded", mark, { once: true });
  })();\n`;
  const file = resolve(
    output ?? (mode === "release" ? "dist" : ".kw"),
    slug + ".user.js",
  );
  await Bun.write(file, code);
  return { code, file, marker, id, slug, version };
}
export type Build = Awaited<ReturnType<typeof build>>;
