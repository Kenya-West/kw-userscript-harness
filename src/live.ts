import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { build, hash, json, save, settings, type Build } from "./project.ts";
import { freePort, provision, sm } from "./runner.ts";

const key = hash(process.cwd());
const dir = join(homedir(), ".kw-userscript-harness", key);
const profile = join(dir, "chromium");
const session = ".kw/live.json";
const pause = ".kw/review";
const busy = ".kw/applying";
const watchLock = ".kw/watching";
const pending = ".kw/pending.json";
const id = "Dkw" + key;
const command = (...args: string[]) => sm(["--run", id, ...args], true);
type Live = Pick<Build, "id" | "marker" | "file"> & {
  port: number;
  url: string;
  target: string;
};

export function live(): Live {
  if (!existsSync(session))
    throw Error("Start a session with bun run dev first.");
  return json(session);
}

export async function browserPort(publishing = false) {
  await provision();
  mkdirSync(dir, { recursive: true });
  const path = join(dir, publishing ? "publish-port.json" : "port.json");
  const port: number = existsSync(path) ? json(path) : await freePort();
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("Invalid browser port");
  save(path, port);
  await sm([
    "--open-browser",
    "--browser-type",
    "chromium",
    "--profile",
    publishing ? join(dir, "publishing") : profile,
    "--browser",
    String(port),
    "--manager",
    "tm",
    "manager",
    "install",
  ]);
  return port;
}

function describe(s: Live) {
  console.log(`Shared tab ${s.target} • ${s.url}
Chrome DevTools MCP: chrome-devtools-mcp --browserUrl=http://127.0.0.1:${s.port}
Select the target page explicitly. Session: ${id}`);
}

async function verify(s: Live) {
  const tabs = await command("tabs");
  if (
    !tabs
      .split("\n")
      .some(
        (line) =>
          line.includes("T1:") &&
          line.includes(s.target) &&
          line.trim().startsWith("*"),
      )
  )
    throw Error(
      "Shared target has changed. Inspect the tab before continuing.\n" + tabs,
    );
  const expr =
    "document.documentElement.getAttribute(" + JSON.stringify(s.marker) + ")";
  for (let tries = 0; tries < 6; tries++) {
    const result = await command("eval", "--page", expr);
    if (result === JSON.stringify(s.id) || result === s.id) {
      console.log("Verified current build " + s.id);
      return;
    }
    await Bun.sleep(350);
  }
  throw Error(
    "Build " +
      s.id +
      " did not signal startup. Check the URL, @match, sign-in and console. Run bun run status after fixing.",
  );
}

function targetURL(input?: string) {
  const first = [settings().meta.match].flat()[0];
  const url = new URL(input ?? first.replace(/\*$/, ""));
  if (
    !/^https?:$/.test(url.protocol) ||
    url.href.includes("*") ||
    url.username ||
    url.password
  )
    throw Error("Pass an explicit http(s) URL to dev.");
  return url.href;
}

async function exclusive(fn: () => Promise<void>) {
  mkdirSync(".kw", { recursive: true });
  try {
    writeFileSync(busy, String(process.pid), { flag: "wx" });
  } catch {
    throw Error(
      "Update in progress. If the process in .kw/applying exited, remove that file and retry.",
    );
  }
  try {
    await fn();
  } finally {
    rmSync(busy, { force: true });
  }
}

async function apply(resuming = false) {
  if (existsSync(pause) && !resuming) {
    console.log("Review active. Holding changes until bun run resume.");
    return;
  }
  const s = live();
  const next = await build("dev");
  if (s.file !== next.file)
    throw Error("Project was renamed. Stop and restart dev.");
  if (next.id !== s.id || existsSync(pending)) {
    save(pending, { id: next.id });
    if (existsSync(pause) && !resuming) return;
    console.log(await command("update"));
    s.id = next.id;
    save(session, s);
    rmSync(pending, { force: true });
  }
  await verify(s);
}

export async function review() {
  const s = live();
  writeFileSync(pause, "");
  for (let i = 0; existsSync(busy); i++) {
    if (i > 600)
      throw Error(
        "Still waiting for .kw/applying. Confirm the update has ended before taking over.",
      );
    await Bun.sleep(100);
  }
  console.log(
    "Review active. No automatic reloads. Inspect the tab before bun run resume.",
  );
  describe(s);
}
export async function resume() {
  await exclusive(async () => {
    await apply(true);
    rmSync(pause, { force: true });
  });
}
export async function status() {
  const s = live();
  describe(s);
  console.log(existsSync(pause) ? "Developer reviewing" : "Agent control");
  console.log(await command("tabs"));
  await verify(s);
}

export async function stop() {
  await exclusive(async () => {
    if (existsSync(session)) {
      const list = await sm(["list"], true);
      if (list.includes(id)) await sm(["stop", id]);
    }
    for (const file of [session, pause, pending, watchLock])
      rmSync(file, { force: true });
    console.log(
      "Stopped the project run. The dedicated browser profile is retained.",
    );
  });
}

function fingerprint() {
  const files = [
    "userscript.json",
    "package.json",
    ...new Bun.Glob("src/**/*").scanSync({ onlyFiles: true }),
  ];
  return hash(
    files
      .sort()
      .map((path) => path + ":" + hash(readFileSync(path, "base64")))
      .join("|"),
  );
}
export async function dev(url?: string, once = false) {
  let seen = fingerprint();
  await exclusive(async () => {
    if (
      existsSync(session) &&
      !existsSync(pause) &&
      !(await sm(["list"], true)).includes(id)
    ) {
      rmSync(session);
    }
    if (existsSync(session)) {
      if (url && live().url !== targetURL(url))
        throw Error("Run bun run stop before changing the target.");
      describe(live());
      await apply();
      return;
    }
    const page = targetURL(url);
    const { id: buildId, file, marker } = await build("dev");
    const port = await browserPort();
    const result = await sm([
      "--existing-browser",
      "--browser",
      String(port),
      "--manager",
      "tm",
      "--run",
      id,
      "start",
      file,
      page,
      "--detach",
      "--stop-after-idle-seconds",
      "0",
    ]);
    const target = result.match(/targetId=([0-9a-f]+)/i)?.[1] ?? "T1";
    const s = { id: buildId, file, marker, port, url: page, target };
    save(session, s);
    describe(s);
    await verify(s);
  });
  if (once) return;
  if (existsSync(watchLock)) {
    const pid = Number(readFileSync(watchLock, "utf8"));
    try {
      process.kill(pid, 0);
      console.log("Watcher already active.");
      return;
    } catch {}
  }
  writeFileSync(watchLock, String(process.pid));
  console.log(
    "Watching src/, package.json and userscript.json. Ctrl+C leaves the browser available.",
  );
  while (
    existsSync(watchLock) &&
    readFileSync(watchLock, "utf8") === String(process.pid)
  ) {
    await Bun.sleep(500);
    if (!existsSync(session) || existsSync(busy)) continue;
    try {
      const current = fingerprint();
      if (seen !== current) {
        seen = current;
        await exclusive(() => apply());
      }
    } catch (err) {
      console.error(String(err));
    }
  }
}
