import { build } from "esbuild";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptsDir, "..");
const testsDir = path.join(root, "tests");
const outDir = await mkdtemp(path.join(tmpdir(), "mermaid-scribe-tests-"));

try {
  const testFiles = (await readdir(testsDir))
    .filter((name) => name.endsWith(".test.ts"))
    .sort()
    .map((name) => path.join(testsDir, name));
  if (testFiles.length === 0) {
    console.error("No test files found in tests/");
    process.exitCode = 1;
  } else {
    const result = await build({
      absWorkingDir: root,
      entryPoints: testFiles,
      outdir: outDir,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node20",
      logLevel: "warning",
    });
    if (result.errors.length > 0) {
      process.exitCode = 1;
    } else {
      await writeFile(
        path.join(outDir, "package.json"),
        JSON.stringify({ type: "module" }),
      );
      const outputs = testFiles.map((file) =>
        path.join(outDir, `${path.basename(file, ".test.ts")}.test.js`),
      );
      const runner = spawnSync(process.execPath, ["--test", ...outputs], {
        cwd: root,
        stdio: "inherit",
      });
      process.exitCode = runner.status ?? 1;
    }
  }
} finally {
  await rm(outDir, { recursive: true, force: true });
}
