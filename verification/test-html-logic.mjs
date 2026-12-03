// Functional test of verification/index.html logic in Node.
// Stubs a minimal DOM, loads the real ethers from ../node_modules,
// evaluates the page's inline script, clicks "Load demo" then "Run",
// and asserts the page reports MATCH with the verified on-chain winners.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { ethers } from "ethers";

const html = readFileSync(
  new URL("./index.html", import.meta.url),
  "utf8"
);
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) throw new Error("no inline script found in index.html");
const script = m[1];

function makeEl(id) {
  return {
    id,
    value: "",
    checked: false,
    innerHTML: "",
    children: [],
    listeners: {},
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
    appendChild(c) { this.children.push(c); this.innerHTML += c.innerHTML || ""; },
  };
}
const els = {};
const documentStub = {
  getElementById: (id) => (els[id] ||= makeEl(id)),
  createElement: (tag) => makeEl(tag),
};

const ctx = vm.createContext({ document: documentStub, ethers, console });
vm.runInContext(script, ctx, { filename: "index-inline.js" });

// 1. Load demo fills the verified demo inputs.
els.demo.listeners.click();
if (els.seed.value !== "ME Live 2026 seed") throw new Error("demo seed not filled");
if (els.tickets.value !== "3") throw new Error("demo tickets not filled");
if (!els.registrants.value.includes("MEID-ANA")) throw new Error("demo registrants not filled");
if (els["opt-split8020"].checked) throw new Error("demo should leave selectors off");

// 2. Run with the demo (on-chain winners pasted) must report MATCH.
els.run.listeners.click();
const out = els.output.innerHTML;
if (!/winners \(3\)[\s\S]*MEID-ANA[\s\S]*MEID-BEN[\s\S]*MEID-CID[\s\S]*waitlist/.test(out)) {
  throw new Error("run output missing expected winners:\n" + out);
}
if (!out.includes("MATCH") || out.includes("MISMATCH")) {
  throw new Error("expected MATCH in run output:\n" + out);
}
if (!out.includes("0x7fb8321737a4d16e2d2157d21b77e04b3b8a761046cb5f5942eb5478170bc768")) {
  throw new Error("drawRandomness missing/wrong in run output:\n" + out);
}
console.log("HTML demo run: MATCH, winners MEID-ANA / MEID-BEN / MEID-CID, randomness matches on-chain.");

// 3. Enabling a selector flag must refuse.
els.output.innerHTML = "";
els["opt-split8020"].checked = true;
els.run.listeners.click();
if (!els.output.innerHTML.includes("Refusing to verify")) {
  throw new Error("selector-enabled run should refuse:\n" + els.output.innerHTML);
}
console.log("HTML selector refusal: OK.");
console.log("ALL HTML LOGIC TESTS PASSED");
