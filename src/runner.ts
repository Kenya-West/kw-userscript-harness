import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createServer } from "node:net";

export async function run(
  cmd: string[],
  quiet = false,
  env: Record<string, string> = {},
) {
  const child = Bun.spawn(cmd, {
    env: { ...process.env, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  const [exit, out, err] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (exit !== 0) throw Error((err + out).trim() || cmd[0] + " exited " + exit);
  if (!quiet && (out || err)) console.log((out + err).trim());
  return out.trim();
}

export async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const address = server.address();
  server.close();
  if (!address || typeof address === "string") throw Error("No loopback port");
  return address.port;
}

export const node = Bun.which("node") ?? "node";
const packageDir = (name: string) =>
  dirname(require.resolve(name + "/package.json"));
const smCli = join(packageDir("sourcemonkey"), "lib/harness/cli.js");
export const sm = (args: string[], quiet = false) =>
  run([node, smCli, ...args], quiet, { SM_DEV_NO_UPDATE_CHECK: "1" });

export async function provision() {
  const major = Number(
    await run([node, "-p", "process.versions.node.split('.')[0]"], true),
  );
  if (major < 22) throw Error("Install Node.js 22+ to run the browser helper.");
  // Resolve the browser version from sm-dev's dependency tree, including its optional peer.
  let owner = createRequire(smCli);
  try {
    owner = createRequire(owner.resolve("@playwright/test"));
  } catch {}
  const core = dirname(owner.resolve("playwright-core/package.json"));
  const check =
    'const {chromium}=require(process.argv[1]);console.log(require("node:fs").existsSync(chromium.executablePath()))';
  if ((await run([node, "-e", check, core], true)) !== "true") {
    console.log("Installing Playwright Chromium…");
    await run([
      node,
      join(core, "cli.js"),
      "install",
      "chromium",
      "--no-shell",
    ]);
  }
}
