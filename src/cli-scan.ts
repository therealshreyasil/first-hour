/**
 * Run one scan from the terminal and print a summary.
 * Usage: bun run src/cli-scan.ts
 */
import { db, recentRuns } from "./db";
import { runScan } from "./scanner";

await runScan("cli");
const run = recentRuns(1)[0];
console.log(`\nScan finished in ${run?.duration_ms ?? "?"} ms — scanned ${run?.scanned ?? 0}, inserted ${run?.inserted ?? 0}`);
for (const r of run?.results ?? []) {
  console.log(`  ${r.source.padEnd(9)} found ${String(r.found).padStart(3)}  accepted ${String(r.scanned).padStart(3)}  new ${String(r.inserted).padStart(3)}  ${r.ms} ms${r.error ? `  ERROR: ${r.error}` : ""}`);
}
const total = db.query("SELECT COUNT(*) AS n FROM jobs").get() as { n: number };
console.log(`\nTotal jobs stored: ${total.n}`);
process.exit(0);
