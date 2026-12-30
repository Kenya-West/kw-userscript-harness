import { test } from "node:test";
import assert from "node:assert/strict";
import { withFixture } from "kw-userscript-harness/testing";

test("highlight survives expanding the article", async () => {
  await withFixture("tests/article.html", async (page) => {
    const button = page.getByRole("button", { name: "Highlight" });
    await button.click();
    await page.locator("summary").click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(
      await page.locator("article").evaluate((el) => el.style.outlineStyle),
      "solid",
    );
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "false");
  });
});
