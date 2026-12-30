import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const site = "https://greasyfork.org";
const base = site + "/en";
function checkOrigin(page) {
  if (new URL(page.url()).origin !== site)
    throw Error(
      "Unexpected site. Sign in to Greasy Fork in the dedicated browser.",
    );
}

export async function submit(page, code, id, asset) {
  page.setDefaultTimeout(12_000);
  const path = id ? "/scripts/" + id + "/versions" : "/script_versions";
  await page.goto(base + (asset ? "/import" : path + "/new"), {
    waitUntil: "domcontentloaded",
  });
  checkOrigin(page);
  if (asset) {
    const form = page.locator('form[action="/en/import/add"]');
    await form.locator('[name="sync_urls"]').fill(asset);
    await form.locator('[name="sync-type"][value="automatic"]').check();
    await form.locator('input[type="submit"]').click();
    checkOrigin(page);
    const links = await page
      .locator('li a[href*="/scripts/"]')
      .evaluateAll((nodes) => [
        ...new Set(
          nodes
            .map((a) => a.href.match(/\/scripts\/(\d+)/)?.[1])
            .filter(Boolean),
        ),
      ]);
    if (links.length !== 1)
      throw Error("Check import results and run release verify --id N.");
    return links[0];
  }

  // Use the documented prefill flow inside the signed-in browser. Never export cookies.
  await page
    .locator('textarea[name="script_version[code]"]')
    .waitFor({ state: "attached" });
  await Promise.all([
    page.waitForURL(base + path + "/prefill", {
      waitUntil: "domcontentloaded",
    }),
    page.evaluate(
      ({ url, code }) => {
        const form = document.createElement("form");
        form.method = "post";
        form.action = url;
        form.enctype = "multipart/form-data";
        const input = document.createElement("textarea");
        input.name = "script_version[code]";
        input.value = code;
        form.append(input);
        document.body.append(form);
        form.submit();
      },
      { url: base + path + "/prefill", code },
    ),
  ]);
  checkOrigin(page);
  const field = page.locator('textarea[name="script_version[code]"]');
  if (
    (await field.inputValue()).trim() !== code.replaceAll("\r\n", "\n").trim()
  )
    throw Error(
      "Greasy Fork returned different script content. Check the form.",
    );
  const form = page.locator("form").filter({ has: field });
  const action = new URL(await form.getAttribute("action"), page.url());
  const expected = id
    ? new RegExp("^/en/scripts/" + id + "(?:-[^/]+)?/versions$")
    : /^\/en\/script_versions$/;
  if (action.origin !== site || !expected.test(action.pathname))
    throw Error("Unexpected submission destination.");
  await form.locator('input[type="submit"][name="commit"]').click();
  await page.waitForURL(
    /^https:\/\/greasyfork\.org\/[^/]+\/scripts\/\d+(?:-[^/?]+)?\/?(?:\?.*)?$/,
  );
  const published = page.url().match(/\/scripts\/(\d+)/)?.[1];
  if (!published || (id && id !== published))
    throw Error("Unexpected script listing.");
  return published;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [port, file, id, asset] = process.argv.slice(2);
  const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
  try {
    const page = await browser.contexts()[0].newPage();
    console.log(await submit(page, readFileSync(file, "utf8"), id, asset));
  } catch (error) {
    console.error(error.message);
    console.error(
      "Check the open Greasy Fork tab for login, verification, warnings or an existing submission. After publication run bun run release verify --id N.",
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
