import { chromium } from "playwright-core";

export async function withFixture(path, check) {
  const { KW_TEST_ENDPOINT, KW_TEST_ORIGIN, KW_TEST_MARKER, KW_TEST_BUILD } =
    process.env;
  if (!KW_TEST_ENDPOINT)
    throw Error("Run bun run test to start the isolated Tampermonkey fixture.");
  const url = new URL(path, KW_TEST_ORIGIN);
  if (url.origin !== KW_TEST_ORIGIN)
    throw Error("Use a local file under tests/.");
  const browser = await chromium.connectOverCDP(KW_TEST_ENDPOINT);
  try {
    const page = browser
      .contexts()[0]
      .pages()
      .find((p) => p.url().startsWith(KW_TEST_ORIGIN + "/"));
    if (!page) throw Error("No fixture tab available.");
    await page.goto(url.href);
    await page.waitForFunction(
      ([key, value]) => document.documentElement.getAttribute(key) === value,
      [KW_TEST_MARKER, KW_TEST_BUILD],
      { timeout: 10000 },
    );
    page.setDefaultTimeout(5000);
    await check(page);
  } finally {
    await browser.close();
  }
}
