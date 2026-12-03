// Builds preview.html: one self-contained file of the frontend (CSS and JS
// inlined from frontend/dist) for sandboxed previews. localStorage is
// renamed to nullStorage (undefined), so the theme-saving calls fall into
// their try/catch instead of failing where storage is blocked.
//   cd frontend && npm run build && cd .. && node scripts/build-preview.mjs
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dist = path.resolve("frontend/dist");
let html = readFileSync(path.join(dist, "index.html"), "utf8");
html = html.replace(/<link rel="stylesheet"[^>]*href="\/([^"]+)"[^>]*>/g,
  (_, href) => `<style>\n${readFileSync(path.join(dist, href), "utf8")}\n</style>`);
html = html.replace(/<script type="module"[^>]*src="\/([^"]+)"[^>]*><\/script>/g,
  (_, src) => `<script type="module">\n${readFileSync(path.join(dist, src), "utf8").replace(/<\/script/g, "<\\/script")}\n</script>`);
html = html.replace(/\blocalStorage\b/g, "nullStorage");
writeFileSync("preview.html", html);
console.log(`preview.html written (${html.length} bytes)`);
