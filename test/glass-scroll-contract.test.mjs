import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("glass scrolling on production public pages, crisis exempt", async () => {
  const css = await read("public/glass-scroll.css");
  assert.match(css, /backdrop-filter: blur\(14px\)/);
  assert.match(css, /html \{ scroll-behavior: smooth; \}/);
  assert.match(css, /@supports \(animation-timeline: view\(\)\)/);
  assert.match(css, /main > \*:not\(\[data-crisis\]\)/);
  assert.match(css, /\[data-crisis\], \[data-crisis\] \* \{ animation: none !important/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /prefers-reduced-transparency: reduce/);

  for (const page of [
    "what-is-sekret-bip",
    "how-it-works",
    "privacy-and-safety",
    "site-map",
    "account-deletion",
  ]) {
    const html = await read(`public/${page}/index.html`);
    assert.match(html, /\/glass-scroll\.css/, page);
  }

  // Support/safety contact stays calm and instant: no glass layer, no motion.
  const support = await read("public/support/index.html");
  assert.doesNotMatch(support, /glass-scroll\.css/);
});
