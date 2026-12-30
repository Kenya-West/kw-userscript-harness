// Every URL is intercepted in an isolated context. Never touch a real publisher account.
import { chromium } from "playwright-core";
import { test } from "node:test";
import assert from "node:assert/strict";
import { submit } from "../src/post.mjs";

for (const mode of ["create", "update", "github"]) {
  test(mode + " uses the intended Greasy Fork form", async () => {
    const browser = await chromium.launch({ channel: "chromium" });
    try {
      const context = await browser.newContext({ serviceWorkers: "block" });
      const page = await context.newPage();
      const id = mode === "update" ? "123" : "";
      const path = id ? "/en/scripts/123/versions" : "/en/script_versions";
      const code = "// Test script";
      const asset =
        mode === "github"
          ? "https://github.com/test/demo/releases/latest/download/demo.user.js"
          : "";
      const posted = [];
      await context.route("**/*", async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== "https://greasyfork.org") return route.abort();
        const html = (body) =>
          route.fulfill({ contentType: "text/html", body });
        if (req.method() === "POST")
          posted.push([url.pathname, req.postData()]);
        if (url.pathname === "/en/import")
          return html(
            '<form action="/en/import/add" method="post"><textarea name="sync_urls"></textarea><input name="sync-type" type="radio" value="automatic"><input type="submit"></form>',
          );
        if (url.pathname === "/en/import/add")
          return html(
            '<main><li><a href="/en/scripts/123-test">Test</a></li></main>',
          );
        if (url.pathname === path)
          return route.fulfill({
            status: 303,
            headers: { Location: "https://greasyfork.org/en/scripts/123-test" },
          });
        if (url.pathname === "/en/scripts/123-test")
          return html("<h1>Posted</h1>");
        return html(
          `<form action="${path}" method="post"><textarea name="script_version[code]">${code}</textarea><input type="submit" name="commit"></form>`,
        );
      });
      assert.equal(await submit(page, code, id, asset), "123");
      if (asset) {
        assert.equal(posted.length, 1);
        assert.match(posted[0][1], /sync-type=automatic/);
        assert.ok(posted[0][1].includes(encodeURIComponent(asset)));
      } else {
        assert.deepEqual(
          posted.map(([path]) => path),
          [path + "/prefill", path],
        );
        assert.ok(posted[0][1].includes(code));
      }
    } finally {
      await browser.close();
    }
  });
}
