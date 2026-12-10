import { expect, test } from "@playwright/test";

const POST = "/blog/2025/using-ngrok-to-test-some-web-things/";

// One book face carries the site (#249): Dreamer Culture is only the wordmark, Ingram Mono
// only the flower, code and the Terminal. Shadow roots and pseudo-elements aren't walked.
test("EB Garamond sets the text; Dreamer Culture only the wordmark; Ingram Mono only the flower, code and the Terminal", async ({ page }) => {
  await page.goto("/work/");
  const caseUrl = await page.locator("main a[href^='/work/']:not([href='/work/'])").first().getAttribute("href");

  const offenders: string[] = [];
  for (const url of ["/", "/about/", "/blog/", "/notes/", "/work/", "/games-that-i-may-or-may-not-play/", POST, caseUrl!]) {
    await page.goto(url);
    offenders.push(...(await page.evaluate((path) => {
      const wordmark = document.querySelector('header a[href="/"]:not(menu-mobile *)');
      const wrong: string[] = [];
      for (const el of document.querySelectorAll("body *")) {
        const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
        if (!ownText || el.closest("noscript, script, style, template")) continue;
        const family = getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g, "").trim();
        const expected = el === wordmark ? "Dreamer Culture" : el.closest("menu-flower, code, pre, kbd, samp") ? "Ingram Mono" : "EB Garamond";
        if (family !== expected) wrong.push(`${path} <${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}">: ${family}, expected ${expected}`);
      }
      return wrong;
    }, url)));
  }
  expect(offenders).toEqual([]);

  await page.keyboard.press("Control+Shift+C");
  await expect(page.locator("#overlay-dialog")).toHaveCSS("font-family", /^"?Ingram Mono/);
});

for (const theme of ["pinky", "dark"]) {
  test(`${theme}: emphasis uses the book face's real SemiBold and Italic, never synthetic glyphs`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
    await page.goto(POST);
    await page.evaluate(async () => {
      const sample = document.createElement("p");
      sample.id = "typography-sample";
      sample.innerHTML = 'Regular text, <strong>strong emphasis</strong>, <b>bold emphasis</b>, <em>gentle emphasis</em> and <i>alternate voice</i>.';
      document.querySelector("article")!.prepend(sample);
      await document.fonts.ready;
    });

    const sample = page.locator("#typography-sample");
    for (const tag of ["strong", "b", "em", "i"]) {
      const emphasis = sample.locator(tag);
      const bold = tag === "strong" || tag === "b";
      await expect(emphasis).toHaveCSS("font-synthesis", "none");
      await expect(emphasis).toHaveCSS("font-family", /^"EB Garamond"/);
      await expect(emphasis).toHaveCSS("font-weight", bold ? "600" : "400");
      await expect(emphasis).toHaveCSS("font-style", bold ? "normal" : "italic");
      await expect(emphasis).toHaveCSS("text-decoration-line", "none");
      await expect(emphasis).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const ratio = await emphasis.evaluate(
        (el) => parseFloat(getComputedStyle(el).fontSize) / parseFloat(getComputedStyle(el.parentElement!).fontSize),
      );
      expect(ratio).toBe(1);
    }
    // Those styles load real faces (fonts.css), not the Regular standing in for them.
    const faces = await page.evaluate(() =>
      Promise.all(['600 1em "EB Garamond"', 'italic 1em "EB Garamond"'].map(async (font) =>
        (await document.fonts.load(font)).map((face) => `${face.style} ${face.weight}`))),
    );
    expect(faces).toEqual([["normal 600"], ["italic 400"]]);

    for (const heading of await page.locator("h1, h2, h3, h4").all()) {
      await expect(heading).toHaveCSS("font-weight", "400");
      await expect(heading).toHaveCSS("font-style", "normal");
      await expect(heading).toHaveCSS("letter-spacing", "normal");
    }

    await page.keyboard.press("Control+Shift+C");
    await expect(page.locator("#overlay-input")).toBeFocused();
    await expect(page.locator("#overlay-dialog")).toHaveCSS("font-synthesis", "weight style small-caps");
    await page.goto("/books/");
    await expect(page.locator("body")).toHaveCSS("font-synthesis", "weight style small-caps");
  });
}
