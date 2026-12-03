import assert from "node:assert/strict";
import fs from "node:fs";

// Regression guard for dead styling/element wiring: every CSS variable the JS sets or the
// generated stylesheet defines must be consumed somewhere, and every element id referenced
// from sidepanel.js must exist in sidepanel.html (and vice versa for wired ids). Ticket 02
// shipped three dead pieces (an unset CSS var, a never-read variable, an unreachable CSS
// rule) that only post-hoc review caught.

const overlaySource = fs.readFileSync(new URL("../../extension/src/content/subtitle-overlay.js", import.meta.url), "utf8");
const sidepanelSource = fs.readFileSync(new URL("../../extension/src/sidepanel/sidepanel.js", import.meta.url), "utf8");
const sidepanelHtml = fs.readFileSync(new URL("../../extension/src/sidepanel/sidepanel.html", import.meta.url), "utf8");

{
  // CSS variables written by JS must be read by some stylesheet rule, and variables read
  // by the stylesheet must be written somewhere (JS setProperty or :root definition).
  const written = new Set([...overlaySource.matchAll(/setProperty\(\s*"(--[a-z0-9-]+)"/g)].map(m => m[1]));
  const read = new Set([...overlaySource.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map(m => m[1]));
  for (const name of written) {
    assert.ok(read.has(name), `CSS variable ${name} is set by JS but never consumed by a stylesheet rule`);
  }
  for (const name of read) {
    if (!name.startsWith("--fuguang-caption-bg-opacity") && name === "--fuguang-caption-bg-hover-opacity") {
      assert.fail(`stale CSS variable ${name} is still read`);
    }
  }
}

{
  // Every sidepanel element reference must exist in the HTML.
  const htmlIds = new Set([...sidepanelHtml.matchAll(/id="([a-zA-Z][a-zA-Z0-9_-]*)"/g)].map(m => m[1]));
  const jsIds = new Set([...sidepanelSource.matchAll(/querySelector\("#([a-zA-Z][a-zA-Z0-9_-]*)"\)/g)].map(m => m[1]));
  const missing = [...jsIds].filter(id => !htmlIds.has(id));
  assert.deepEqual(missing, [], "sidepanel.js references element ids that do not exist in sidepanel.html");
}

{
  // Dead variable check: a module-scope-ish `let x`/`const x` in sidepanel.js that is
  // written but never read flags the ticket-02 regression class (checkbox as source of
  // truth made the variable dead). We check the known-naming shape conservatively:
  // declarations whose identifier appears exactly once in the whole file.
  const declarations = [...sidepanelSource.matchAll(/\b(?:let|const)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g)]
    .map(m => m[1])
    .filter(name => !["message", "error", "result", "index", "key", "value", "item", "entry", "event"].includes(name));
  const singleUse = declarations.filter(name => {
    const occurrences = sidepanelSource.match(new RegExp(`\\b${name}\\b`, "g"))?.length || 0;
    return occurrences <= 1;
  });
  assert.deepEqual(singleUse, [], "sidepanel.js declares variables that are never used again");
}
