// Builds the localized static pages from _build/templates + _build/i18n.
//
//   node _build/build.mjs
//
// English is served at the site root, Turkish at /tr/ and Polish at /pl/.
// Template syntax:
//   {{>name}}        shared markup from _build/partials/name.html
//   {{@current:/path/}}  aria-current="page" on the link to the page being built
//   {{section.key}}  text from _build/i18n/<lang>.json (may contain inline HTML)
//   {{@lang}} {{@locale}} {{@home}} {{@canonical}} {{@s}}  per-language values
//   {{@alternates}} {{@langMenu}} {{@langRow}}             generated markup
//   {{@link:/path/}}  localized URL when that page is built for the language, else the English one
//   {{@content}} {{@toc}} {{doc.key}}  legal documents: body, contents list, copy from "legal.<doc>"
// Legal text in _build/content keeps normal punctuation; the no-period rule only covers site copy.
// The build fails on a missing translation key, so all three languages stay complete.
// Folders starting with "_" are not published by GitHub Pages (Jekyll), so this stays private.

import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const SITE = "https://finrival.com";
// App Store Connect campaign link "website": downloads from the site show up under Analytics > Campaigns
const APP_STORE_URL = "https://apps.apple.com/app/apple-store/id6802657842?pt=129327647&ct=website&mt=8";
// Google Play listing; the referrer shows website installs under Play Console > Acquisition
const PLAY_URL = "https://play.google.com/store/apps/details?id=com.finrival.app&referrer=utm_source%3Dfinrival.com%26utm_medium%3Dwebsite";

const LANGS = {
  en: { prefix: "", locale: "en_US", code: "EN", name: "English" },
  tr: { prefix: "/tr", locale: "tr_TR", code: "TR", name: "Türkçe" },
  pl: { prefix: "/pl", locale: "pl_PL", code: "PL", name: "Polski" },
};

// Pages that exist in every language. Add a page here once its template is localized.
const PAGES = [
  { path: "/", template: "home.html" },
  { path: "/product/", template: "product.html" },
  { path: "/ai/", template: "ai.html" },
  { path: "/pro/", template: "pro.html" },
  { path: "/support/", template: "support.html" },
  // Legal documents: text in _build/content/<lang>/<doc>.html, page copy under "legal.<doc>"
  { path: "/privacy/", template: "legal.html", doc: "privacy" },
  { path: "/terms/", template: "legal.html", doc: "terms" },
  { path: "/delete-account/", template: "legal.html", doc: "delete" },
  // About and Finrival Learn guides: same document layout, text in _build/content/<lang>/<doc>.html
  { path: "/about/", template: "legal.html", doc: "about" },
  { path: "/learn/", template: "legal.html", doc: "learn" },
  { path: "/learn/what-is-a-stock/", template: "legal.html", doc: "learn-stock" },
  { path: "/learn/market-cap/", template: "legal.html", doc: "learn-marketcap" },
  { path: "/learn/candlestick-charts/", template: "legal.html", doc: "learn-candles" },
  { path: "/learn/gainers-and-decliners/", template: "legal.html", doc: "learn-movers" },
  // English only: other languages link to the English page
  { path: "/learn/volume-and-trading-activity/", template: "legal.html", doc: "learn-volume", langs: ["en"] },
  { path: "/learn/etfs/", template: "legal.html", doc: "learn-etf", langs: ["en"] },
  { path: "/learn/dividends/", template: "legal.html", doc: "learn-dividends", langs: ["en"] },
  { path: "/learn/pe-ratio/", template: "legal.html", doc: "learn-pe", langs: ["en"] },
  { path: "/learn/earnings-reports/", template: "legal.html", doc: "learn-earnings", langs: ["en"] },
  { path: "/learn/risk-and-volatility/", template: "legal.html", doc: "learn-risk", langs: ["en"] },
  { path: "/learn/stocks-vs-crypto/", template: "legal.html", doc: "learn-crypto", langs: ["en"] },
  { path: "/learn/practice-trading/", template: "legal.html", doc: "learn-practice", langs: ["en"] },
  // GitHub Pages serves the root /404.html for missing URLs; it loads /tr/ or /pl/404.html itself
  { path: "/404.html", template: "404.html", noindex: true },
];

const pageLangs = (page) => page.langs || Object.keys(LANGS);
const localized = new Map(PAGES.map((p) => [p.path, pageLangs(p)]));
const urlFor = (lang, path) => (localized.get(path)?.includes(lang) ? LANGS[lang].prefix + path : path);

function lookup(dict, key, lang) {
  const value = key.split(".").reduce((node, part) => (node == null ? node : node[part]), dict);
  if (typeof value !== "string") throw new Error(`Missing "${key}" in ${lang}.json`);
  // House style: no sentence-final periods in site copy. "aiChat" and "learnQ" are exempt: they quote
  // the app's own chat and Learn question word for word, punctuation included.
  if (!/^(aiChat|learnQ)\./.test(key) && /\.\s*$/.test(value)) throw new Error(`"${key}" in ${lang}.json ends with a period`);
  return value;
}

function langLinks(path, current, indent) {
  return Object.entries(LANGS)
    .map(([lang, meta]) => {
      const active = lang === current ? ' aria-current="true"' : "";
      // A page missing in this language switches to that language's Learn page
      const href = localized.get(path)?.includes(lang) === false ? LANGS[lang].prefix + "/learn/" : urlFor(lang, path);
      return `${indent}<a href="${href}" hreflang="${lang}" lang="${lang}" data-lang-pick="${lang}"${active}>${meta.name}</a>`;
    });
}

// "On this page" list built from the document's <h2 id="..."> headings
function tocFor(content) {
  return [...content.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
    .map(([, id, title]) => `              <li><a href="#${id}">${title.replace(/<[^>]+>/g, "").trim()}</a></li>`)
    .join("\n");
}

function render(template, lang, dict, page, content = "") {
  const meta = LANGS[lang];
  // The language switch on the 404 page leads to the home pages, not to other 404 pages
  const switchPath = page.noindex ? "/" : page.path;
  const vars = {
    lang,
    locale: meta.locale,
    home: urlFor(lang, "/"),
    canonical: SITE + urlFor(lang, page.path),
    s: lang,
    langCode: meta.code,
    langName: meta.name,
    alternates: [
      ...pageLangs(page).map((l) => `  <link rel="alternate" hreflang="${l}" href="${SITE + urlFor(l, page.path)}">`),
      `  <link rel="alternate" hreflang="x-default" href="${SITE + page.path}">`,
    ].join("\n"),
    // Link previews: one 1200x630 card per language, made from _build/og/card.html
    social: [
      `  <meta property="og:image" content="${SITE}/assets/img/og-${lang}.png">`,
      `  <meta property="og:image:width" content="1200">`,
      `  <meta property="og:image:height" content="630">`,
      `  <meta property="og:image:alt" content="${lookup(dict, "meta.ogImageAlt", lang)}">`,
      `  <meta name="twitter:card" content="summary_large_image">`,
      `  <meta name="twitter:image" content="${SITE}/assets/img/og-${lang}.png">`,
    ].join("\n"),
    // App Store listing; this address opens the App Store app on iPhone in the visitor's own storefront
    appStore: APP_STORE_URL,
    playStore: PLAY_URL,
    // "Get the app" scrolls to the page's own download section, or to the one on the home page
    download: template.includes('id="download"') ? "#download" : urlFor(lang, "/") + "#download",
    langMenu: langLinks(switchPath, lang, "")
      .map((a) => `            <li>${a.replace("</a>", '<svg class="ic"><use href="#i-tick"/></svg></a>')}</li>`)
      .join("\n"),
    langRow: langLinks(switchPath, lang, "        ").join("\n"),
    toc: tocFor(content),
  };

  // Document text goes in first so its {{@link:...}} tokens are localized too
  const source = template.replace("{{@content}}", content);
  return source.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, token) => {
    if (token.startsWith("@link:")) return urlFor(lang, token.slice(6));
    if (token.startsWith("@current:")) return token.slice(9) === page.path ? ' aria-current="page"' : "";
    if (token.startsWith("@")) {
      const value = vars[token.slice(1)];
      if (value === undefined) throw new Error(`Unknown build variable ${token}`);
      return value;
    }
    if (token.startsWith("doc.")) return lookup(dict, `legal.${page.doc}.${token.slice(4)}`, lang);
    return lookup(dict, token, lang);
  });
}

const dicts = Object.fromEntries(
  await Promise.all(
    Object.keys(LANGS).map(async (lang) => [lang, JSON.parse(await readFile(join(here, "i18n", `${lang}.json`), "utf8"))])
  )
);

// {{>name}} pulls in _build/partials/name.html (shared header, footer, icon sprite)
async function loadTemplate(file) {
  const source = await readFile(join(here, "templates", file), "utf8");
  const names = [...new Set([...source.matchAll(/\{\{>\s*([\w-]+)\s*\}\}\n?/g)].map((m) => m[1]))];
  const parts = Object.fromEntries(
    await Promise.all(names.map(async (n) => [n, await readFile(join(here, "partials", `${n}.html`), "utf8")]))
  );
  return source.replace(/\{\{>\s*([\w-]+)\s*\}\}\n?/g, (_, n) => parts[n]);
}

for (const page of PAGES) {
  const template = await loadTemplate(page.template);
  for (const lang of pageLangs(page)) {
    const content = page.doc ? await readFile(join(here, "content", lang, `${page.doc}.html`), "utf8") : "";
    const html = render(template, lang, dicts[lang], page, content).replace(
      "<!DOCTYPE html>",
      `<!DOCTYPE html>\n<!-- Generated by _build/build.mjs from _build/templates/${page.template} and _build/i18n/${lang}.json. Edit those, not this file. -->`
    );
    const file = urlFor(lang, page.path) + (page.path.endsWith("/") ? "index.html" : "");
    const out = join(root, file);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, html);
    console.log(`built ${file}`);
  }
}

// Web Terminal (/terminal/): Google tag, conversion tracking, cookie banner, loading screen and
// one page per Terminal section. terminal/index.html is copied in from the app repository by
// scripts/build-terminal.cjs, which overwrites it, so every build adds these again between
// finrival:* markers (replacing any earlier copy). The section pages (/terminal/compare/ …) are the
// same app with their own title, description and link preview; the app opens the right section
// from the address (terminalRoute.web.js in the app repository).
const TERMINAL_PAGES = [
  { path: "", title: "Finrival Web Terminal · Markets, charts and AI in your browser",
    desc: "Free in your browser: today's biggest movers, side-by-side comparisons, live charts, market news, practice trading with Rival and answers from Finrival AI" },
  { path: "compare", title: "Compare stocks side by side · Finrival Web Terminal",
    desc: "Put companies side by side: percentage change or real prices on one chart, $1,000 then and now, and Finrival AI to explain the difference" },
  { path: "news", title: "Market news with AI explanations · Finrival Web Terminal",
    desc: "The latest market headlines by topic, newest first, with the companies they mention and Finrival AI one click away" },
  { path: "learn", title: "Daily Five: learn the market in short rounds · Finrival Web Terminal",
    desc: "Five quick rounds every market day built from real closing prices: which closed higher, logos, myth or fact and more" },
  { path: "rival", title: "Rival: practice investing with 100,000 credits · Finrival Web Terminal",
    desc: "Build a practice portfolio with fictional credits, level up, track diversification and complete missions. No real money" },
  { path: "watchlist", title: "Your watchlist · Finrival Web Terminal",
    desc: "Follow the companies and crypto you care about, with charts and prices at the last close, synced with the Finrival app" },
];
const terminalFile = join(root, "terminal", "index.html");
if (existsSync(terminalFile)) {
  const MARK = /\n?<!-- finrival:(tracking|page) -->[\s\S]*?<!-- \/finrival:\1 -->\n?/g;
  const SPLASH = /<!-- finrival:splash -->[\s\S]*?<!-- \/finrival:splash -->/g;
  const wrap = (name, s) => `\n<!-- finrival:${name} -->\n${s}<!-- /finrival:${name} -->\n`;
  const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const copy = Object.fromEntries(
    Object.entries(dicts).map(([lang, d]) => [
      lang,
      { ...d.consent, privacy: urlFor(lang, "/privacy/") },
    ])
  );
  const attr = esc(JSON.stringify(copy));
  const head = await readFile(join(here, "partials", "gtag.html"), "utf8");
  const banner = (await readFile(join(here, "partials", "consent-terminal.html"), "utf8")).replace("{{@consentCopy}}", attr);
  // Loading screen inside #root: shown while the app downloads, replaced by the app when it starts
  const loading = Object.fromEntries(Object.entries(dicts).map(([lang, d]) => [lang, d.terminalLoading]));
  const splash = (await readFile(join(here, "partials", "terminal-splash.html"), "utf8")).replace("{{@loadingCopy}}", esc(JSON.stringify(loading)));
  const pageMeta = (p) => {
    const url = `${SITE}/terminal/${p.path ? p.path + "/" : ""}`;
    return [
      `  <title>${p.title}</title>`,
      // The section pages repeat the same app shell, so search engines index only /terminal/
      ...(p.path ? [`  <meta name="robots" content="noindex, follow">`] : []),
      `  <meta name="description" content="${esc(p.desc)}">`,
      `  <link rel="canonical" href="${url}">`,
      `  <meta property="og:type" content="website">`,
      `  <meta property="og:site_name" content="Finrival">`,
      `  <meta property="og:url" content="${url}">`,
      `  <meta property="og:title" content="${esc(p.title)}">`,
      `  <meta property="og:description" content="${esc(p.desc)}">`,
      `  <meta property="og:image" content="${SITE}/assets/img/og-terminal.png">`,
      `  <meta property="og:image:width" content="1200">`,
      `  <meta property="og:image:height" content="630">`,
      `  <meta property="og:image:alt" content="The Finrival Web Terminal showing today's market movers">`,
      `  <meta name="twitter:card" content="summary_large_image">`,
      `  <meta name="twitter:image" content="${SITE}/assets/img/og-terminal.png">`,
      `  <meta name="theme-color" content="#0E1013">`,
      "",
    ].join("\n");
  };
  let shell = (await readFile(terminalFile, "utf8")).replace(MARK, "").replace(SPLASH, "").replace(/\s*<title>[^<]*<\/title>/g, "");
  if (!shell.includes("</head>") || !shell.includes("</body>") || !shell.includes('<div id="root"></div>')) {
    throw new Error("terminal/index.html has no </head>, </body> or empty #root");
  }
  // The Expo export ships Expo's default favicon: use the Finrival icons of the rest of the site
  const icons = [
    `<link rel="icon" href="/favicon.ico" sizes="48x48">`,
    `<link rel="icon" href="/assets/img/favicon-96.png" type="image/png" sizes="96x96">`,
    `<link rel="icon" href="/assets/img/icon-192.png" type="image/png" sizes="192x192">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
  ].join("\n");
  shell = shell.replace(/<link rel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>\s*/g, "");
  await copyFile(join(root, "favicon.ico"), join(root, "terminal", "favicon.ico"));
  shell = shell
    .replace("</head>", `${icons}\n</head>`)
    .replace("</head>", wrap("tracking", `${head}  <script src="/assets/js/track.js?v=20261118a"></script>\n`) + "</head>")
    .replace('<div id="root"></div>', `<div id="root"><!-- finrival:splash -->${splash.trim()}<!-- /finrival:splash --></div>`)
    .replace("</body>", wrap("tracking", banner) + "</body>");
  for (const p of TERMINAL_PAGES) {
    const out = join(root, "terminal", p.path, "index.html");
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, shell.replace("</head>", wrap("page", pageMeta(p)) + "</head>"));
  }
  console.log(`built /terminal/ and ${TERMINAL_PAGES.length - 1} section pages`);
}

// Sitemap with every language version of each page, and robots.txt pointing to it
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...PAGES.filter((p) => !p.noindex).flatMap((page) =>
    pageLangs(page).map((lang) =>
      [
        "  <url>",
        `    <loc>${SITE + urlFor(lang, page.path)}</loc>`,
        ...pageLangs(page).map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE + urlFor(l, page.path)}"/>`),
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE + page.path}"/>`,
        "  </url>",
      ].join("\n")
    )
  ),
  // The Terminal (Finrival web app) is one page per section for every language; it is built
  // from the app repository with `node scripts/build-terminal.cjs` and copied into /terminal/.
  ...TERMINAL_PAGES.filter((p) => !p.path).map((p) => `  <url>\n    <loc>${SITE}/terminal/${p.path ? p.path + "/" : ""}</loc>\n  </url>`),
  "</urlset>",
  "",
].join("\n");
await writeFile(join(root, "sitemap.xml"), sitemap);
await writeFile(join(root, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
console.log("built /sitemap.xml and /robots.txt");
