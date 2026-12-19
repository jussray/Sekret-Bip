import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('robots.txt exposes only exact public discovery paths', () => {
  const robots = read('public/robots.txt');

  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/$/m);
  assert.match(robots, /^Allow: \/\$$/m);
  assert.match(robots, /^Allow: \/auth\.md\$$/m);
  assert.match(robots, /^Allow: \/what-is-sekret-bip\/$/m);
  assert.match(robots, /^Allow: \/how-it-works\/$/m);
  assert.match(robots, /^Allow: \/privacy-and-safety\/$/m);
  assert.match(robots, /^Allow: \/site-map\/$/m);
  assert.match(robots, /^Allow: \/llms\.txt\$/m);
  assert.match(robots, /^Allow: \/robots\.txt\$$/m);
  assert.match(robots, /^Allow: \/sitemap\.xml\$$/m);
  assert.match(robots, /^Sitemap: https:\/\/sekretbip\.net\/sitemap\.xml$/m);
});

test('named robots groups and crawler policy preserve the bounded discovery list', () => {
  const robots = read('public/robots.txt');
  const groups = new Map();
  for (const block of robots.split(/\n\n+/)) {
    const [head, ...rules] = block.trim().split('\n');
    if (!head.startsWith('User-agent: ')) continue;
    const agent = head.slice(12);
    assert.ok(!groups.has(agent), `duplicate robots group: ${agent}`);
    groups.set(agent, rules);
  }

  const paths = ["/$","/auth.md$","/what-is-sekret-bip/","/how-it-works/","/privacy-and-safety/","/site-map/","/llms.txt$","/robots.txt$","/sitemap.xml$","/crawlers.json$"];
  const allowed = ["OAI-SearchBot","ChatGPT-User","Claude-SearchBot","Claude-User","Googlebot","*"];
  const denied = ["GPTBot","ClaudeBot","Google-Extended"];
  assert.deepEqual([...groups.keys()].sort(), [...allowed, ...denied].sort());
  for (const agent of denied) assert.deepEqual(groups.get(agent), ['Disallow: /']);
  for (const agent of allowed) {
    assert.deepEqual(groups.get(agent), ['Disallow: /', ...paths.map(path => `Allow: ${path}`)]);
  }

  const policy = JSON.parse(read('public/crawlers.json'));
  assert.equal(policy.schema, 'juss/ai-crawler-contract@v1');
  assert.deepEqual(policy.public_paths, paths.map(path => path.replace(/\$/, '')));
  assert.equal(policy.policy.write_or_action_authority, 'none');
  assert.equal(policy.policy.model_training, 'deny');
  assert.equal(policy.policy.bulk_dataset_collection, 'deny');
  for (const agent of denied) assert.equal(policy.bots[agent], 'deny');
  for (const agent of allowed.filter(agent => agent !== '*')) {
    assert.equal(policy.bots[agent], 'allow_bounded_public_paths');
  }
  assert.match(read('public/_headers'), /\/crawlers\.json\n  Content-Type: application\/json; charset=utf-8/);
});

test('sitemap.xml contains exactly the canonical public discovery pages', () => {
  const sitemap = read('public/sitemap.xml');
  const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

  assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.deepEqual(locations, [
    'https://sekretbip.net/',
    'https://sekretbip.net/what-is-sekret-bip/',
    'https://sekretbip.net/how-it-works/',
    'https://sekretbip.net/privacy-and-safety/',
    'https://sekretbip.net/site-map/',
  ]);
});

test('public site map and llms summary expose only approved public information', () => {
  const sitemapPage = read('public/site-map/index.html');
  const llms = read('public/llms.txt');

  assert.match(sitemapPage, /<h1>Se'kret Bip site map<\/h1>/);
  assert.match(sitemapPage, /\"@type\": \"ItemList\"/);
  for (const url of [
    'https://sekretbip.net/',
    'https://sekretbip.net/what-is-sekret-bip/',
    'https://sekretbip.net/how-it-works/',
    'https://sekretbip.net/privacy-and-safety/',
  ]) {
    assert.ok(sitemapPage.includes(url));
    assert.ok(llms.includes(url));
  }
  assert.match(llms, /does not publish a retail storefront/i);
  assert.doesNotMatch(sitemapPage + llms, /https:\/\/sekretbip\.net\/(api|account|signup|login|teen|parent)\//i);
});

test('auth.md does not advertise external-agent user delegation', () => {
  const auth = read('public/auth.md');

  assert.match(auth, /^# .*auth\.md$/m);
  assert.match(auth, /Agent audience/);
  assert.match(auth, /^- Human user registration URI: `https:\/\/sekretbip\.net\/signup`$/m);
  assert.match(auth, /Agent registration endpoint: none/);
  assert.match(auth, /Agent provisioning method: none/);
  assert.match(auth, /No public agent credential is currently issued/);
  assert.match(auth, /must not be shared with or delegated to external agents/);
  assert.match(auth, /does not currently publish OAuth Protected Resource Metadata or OAuth Authorization Server Metadata/);
  assert.doesNotMatch(auth, /supports agents acting on behalf of an existing/);
});

test('Cloudflare headers deny training and agent input by default', () => {
  const headers = read('public/_headers');

  assert.match(headers, /^\/\*$/m);
  assert.match(headers, /^  Content-Signal: ai-train=no, search=yes, ai-input=no$/m);
  assert.match(headers, /^\/what-is-sekret-bip\/\*\n  Content-Signal: ai-train=no, search=yes, ai-input=yes$/m);
  assert.match(headers, /^\/how-it-works\/\*\n  Content-Signal: ai-train=no, search=yes, ai-input=yes$/m);
  assert.match(headers, /^\/privacy-and-safety\/\*\n  Content-Signal: ai-train=no, search=yes, ai-input=yes$/m);
  assert.match(headers, /^\/site-map\/\*\n  Content-Signal: ai-train=no, search=yes, ai-input=yes$/m);
  assert.match(headers, /\/llms\.txt\n  Content-Type: text\/plain; charset=utf-8[\s\S]*Content-Signal: ai-train=no, search=yes, ai-input=yes/);
  assert.match(headers, /^\/auth\.md$/m);
  assert.match(headers, /^  Content-Type: text\/markdown; charset=utf-8$/m);
  assert.match(headers, /^\/robots\.txt$/m);
  assert.match(headers, /^  Content-Type: text\/plain; charset=utf-8$/m);
  assert.match(headers, /^\/sitemap\.xml$/m);
  assert.match(headers, /^  Content-Type: application\/xml; charset=utf-8$/m);

  assert.match(headers, /^  X-Frame-Options: DENY$/m);
  assert.match(headers, /^  Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'$/m);
});
