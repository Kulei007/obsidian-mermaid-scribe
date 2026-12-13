// Extra release preflight gates that complement `eslint .` (which mirrors the
// community plugin scanner). Run from the repository root.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const problems = [];

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

// --- Manifest / versions consistency -------------------------------------
const manifest = readJson("manifest.json");
const pkg = readJson("package.json");
const versions = readJson("versions.json");

if (manifest.version !== pkg.version) {
  problems.push(
    `manifest.json version ${manifest.version} != package.json version ${pkg.version}`,
  );
}
if (!Object.prototype.hasOwnProperty.call(versions, manifest.version)) {
  problems.push(`versions.json is missing ${manifest.version}`);
}

// --- Required repository files -------------------------------------------
for (const file of ["README.md", "LICENSE", "manifest.json"]) {
  try {
    statSync(file);
  } catch {
    problems.push(`missing required file: ${file}`);
  }
}

// --- CSS gates ------------------------------------------------------------
const css = readFileSync("styles.css", "utf8");
if (/!important/.test(css)) {
  problems.push("styles.css contains !important (community review flags it)");
}

// --- Source gates ---------------------------------------------------------
const collected = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) walk(full);
    else if (name.endsWith(".ts")) collected.push(full);
  }
}
walk("src");

for (const file of collected) {
  const text = readFileSync(file, "utf8");
  if (/\bconsole\.log\b/.test(text)) {
    problems.push(`${file}: console.log is not allowed in plugin code`);
  }
  // Static inline styles are caught by eslint (obsidianmd rule); assignments
  // from variables are explicitly allowed by the official rule and are used
  // for dynamic colors, so they are not blocked here.
}

if (problems.length > 0) {
  console.error("Preflight failed:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("Preflight passed (versions, files, CSS, console, style gates).");
