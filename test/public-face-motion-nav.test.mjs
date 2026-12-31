import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../public/what-is-sekret-bip/index.html", import.meta.url), "utf8");
test("public face: real nav tabs to real pages", () => {
  for (const href of ["/what-is-sekret-bip/","/how-it-works/","/privacy-and-safety/","/support/","/site-map/"])
    assert.ok(html.includes(`href="${href}"`), href);
  assert.ok(html.includes('aria-current="page"'));
});
test("public face: dynamic motion with reduced-motion kill switch, content never hidden", () => {
  assert.ok(html.includes("@keyframes rise"));
  assert.ok(html.includes("prefers-reduced-motion: reduce"));
  assert.ok(!html.includes("opacity:0;visibility:hidden"));
});
test("public face: calm scene present, crisis boundary truth kept", () => {
  assert.ok(html.includes('class="scene"'));
  assert.ok(html.includes("not a medical, therapy, crisis, or emergency service"));
});
