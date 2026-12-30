import { randomUUID } from "node:crypto";
import { build } from "./project.ts";
import { freePort, node, provision, run, sm } from "./runner.ts";

export async function testProject() {
  await provision();
  const tests = [...new Bun.Glob("tests/**/*.test.mjs").scanSync()];
  if (!tests.length) throw Error("Expected at least one tests/*.test.mjs");
  const files = new Map(
    [...new Bun.Glob("tests/**/*.html").scanSync()].map((file) => [
      "/" + file.replaceAll("\\", "/"),
      Bun.file(file),
    ]),
  );
  const result = await build("test", ".kw/test");
  const port = await freePort();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/")
        return new Response("<!doctype html><title>Test</title>", {
          headers: { "Content-Type": "text/html" },
        });
      const file = files.get(path);
      return file
        ? new Response(file)
        : new Response("Not found", { status: 404 });
    },
  });
  const id = "Dt" + randomUUID().slice(0, 8);
  let started = false;
  try {
    await sm([
      "--temp-browser",
      "--headless",
      "--browser",
      String(port),
      "--manager",
      "tm",
      "--run",
      id,
      "start",
      result.file,
      server.url.href,
      "--detach",
      "--stop-after-idle-seconds",
      "180",
    ]);
    started = true;
    await run([node, "--test", "--test-concurrency=1", ...tests], false, {
      KW_TEST_ENDPOINT: "http://127.0.0.1:" + port,
      KW_TEST_ORIGIN: server.url.origin,
      KW_TEST_MARKER: result.marker,
      KW_TEST_BUILD: result.id,
    });
  } finally {
    server.stop(true);
    if (started) await sm(["stop", id]);
  }
}
