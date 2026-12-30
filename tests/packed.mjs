// Accept a tarball to exercise exactly what an npm consumer receives.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  existsSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
  rmSync,
  openSync,
  closeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { chromium } from "playwright-core";

test("installed CLI creates and exercises a clean project", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kw-packed-"));
  const project = join(dir, "article-demo");
  const read = (file) => readFileSync(join(project, file), "utf8");
  function bun(cwd, ...args) {
    // A detached Chromium may inherit pipe handles on Windows. Don't wait for EOF from it.
    const file = join(dir, "output.log");
    const log = openSync(file, "w");
    try {
      execFileSync("bun", args, {
        cwd,
        stdio: ["ignore", log, log],
        windowsHide: true,
        timeout: 180000,
      });
      return readFileSync(file, "utf8");
    } catch (error) {
      console.error(readFileSync(file, "utf8"));
      throw error;
    } finally {
      closeSync(log);
    }
  }
  try {
    copyFileSync(process.argv[2], join(dir, "package.tgz"));
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        private: true,
        dependencies: { "kw-userscript-harness": "file:./package.tgz" },
      }),
    );
    bun(dir, "install");
    bun(dir, "run", "kw-userscript-harness", "create", "article-demo");
    const manifest = JSON.parse(read("package.json"));
    assert.equal(
      manifest.devDependencies["kw-userscript-harness"],
      JSON.parse(readFileSync("package.json")).version,
    );
    manifest.devDependencies["kw-userscript-harness"] = "file:../package.tgz";
    writeFileSync(join(project, "package.json"), JSON.stringify(manifest));
    bun(project, "install");
    assert.match(read("AGENTS.md"), /review/);
    console.log(bun(project, "run", "test"));
    bun(project, "run", "build");
    const code = read("dist/article-demo.user.js");
    assert.match(code, /==UserScript==/);
    assert.doesNotMatch(code, /data-kw-build-|localhost|\.kw\//);
    for (const args of [["direct"], ["github", "owner/repository"]]) {
      assert.match(bun(project, "run", "release", ...args), /Dry run/);
    }
    if (!process.env.KW_LIVE_TEST) return;

    // Test the unmodified production artifact in a fresh Tampermonkey profile.
    const sm = join(dir, "node_modules/sourcemonkey/lib/harness/cli.js");
    const run = "Drelease" + process.pid;
    const cmd = (...args) =>
      execFileSync(process.execPath, [sm, ...args], {
        cwd: project,
        encoding: "utf8",
        windowsHide: true,
      });
    try {
      cmd(
        "--run",
        run,
        "--temp-browser",
        "--manager",
        "tm",
        "--headless",
        "start",
        "dist/article-demo.user.js",
        "https://example.com/",
        "--detach",
        "--stop-after-idle-seconds",
        "120",
      );
      assert.equal(
        cmd(
          "--run",
          run,
          "eval",
          "--page",
          'document.querySelector("#kw-highlight")?.textContent',
        ).trim(),
        '"Highlight"',
      );
    } finally {
      cmd("stop", run);
    }

    const cli = (...args) => bun(project, "run", ...args);
    const state = () => JSON.parse(read(".kw/live.json"));
    const browser = async () =>
      chromium.connectOverCDP("http://127.0.0.1:" + state().port);
    let connection;
    try {
      console.log(cli("dev", "--once"));
      const first = state();
      cli("review");
      connection = await browser();
      const page = connection
        .contexts()[0]
        .pages()
        .find((p) => p.url() === first.url);
      await page.locator("#kw-highlight").click();
      writeFileSync(
        join(project, "src/index.ts"),
        read("src/index.ts").replace('"Highlight"', '"Try again"'),
      );
      cli("dev", "--once");
      assert.equal(
        await page.locator("#kw-highlight").getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(state().id, first.id);
      console.log(cli("resume"));
      assert.equal(
        await page.locator("#kw-highlight").textContent(),
        "Try again",
      );
      assert.equal(state().target, first.target);
      assert.notEqual(state().id, first.id);
      cli("status");
      await page.evaluate(() => localStorage.setItem("kw-restart", "kept"));
      // Disconnect before blocking this process on the CLI. A suspended debugger
      // can stall the extension targets the new run needs to attach to.
      await connection.close();
      cli("stop");
      connection = await chromium.connectOverCDP(
        "http://127.0.0.1:" + first.port,
      );
      await (await connection.newBrowserCDPSession()).send("Browser.close");
      await connection.close();
      await new Promise((done) => setTimeout(done, 1500));
      cli("dev", "--once");
      assert.equal(state().port, first.port);
      connection = await browser();
      const reopened = connection
        .contexts()[0]
        .pages()
        .find((p) => p.url() === first.url);
      assert.equal(
        await reopened.evaluate(() => localStorage.getItem("kw-restart")),
        "kept",
      );
      const watch = spawn("bun", ["run", "dev"], {
        cwd: project,
        windowsHide: true,
        stdio: "inherit",
      });
      try {
        const ready = join(project, ".kw/watching");
        for (let i = 0; i < 100 && !existsSync(ready); i++)
          await new Promise((done) => setTimeout(done, 200));
        assert.ok(existsSync(ready));
        writeFileSync(
          join(project, "src/index.ts"),
          read("src/index.ts").replace('"Try again"', '"Watched"'),
        );
        await reopened
          .getByRole("button", { name: "Watched" })
          .waitFor({ timeout: 15000 });
        for (
          let i = 0;
          i < 100 && existsSync(join(project, ".kw/applying"));
          i++
        )
          await new Promise((done) => setTimeout(done, 100));
      } finally {
        watch.kill();
      }
    } finally {
      cli("stop");
      if (connection)
        await (await connection.newBrowserCDPSession())
          .send("Browser.close")
          .catch(() => {});
      await connection?.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
