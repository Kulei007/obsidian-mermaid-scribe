import { readFileSync } from "node:fs";

const tag = process.argv[2] ?? "";
const version = tag.replace(/^v/, "").split("-")[0];

if (!version) {
  console.error("Usage: node scripts/verify-version.mjs vX.Y.Z");
  process.exit(1);
}

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const versions = JSON.parse(readFileSync("versions.json", "utf8"));

const problems = [];
if (manifest.version !== version) {
  problems.push(`manifest.json version ${manifest.version} != tag ${version}`);
}
if (pkg.version !== version) {
  problems.push(`package.json version ${pkg.version} != tag ${version}`);
}
if (!Object.prototype.hasOwnProperty.call(versions, version)) {
  problems.push(`versions.json does not contain ${version}`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

console.log(`Version ${version} is consistent across manifest, package and versions.`);
