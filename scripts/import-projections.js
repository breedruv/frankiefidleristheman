// Upload one ML projection window to player_projections (tasks/projections-matchup.md).
//
//   node scripts/import-projections.js <weekly_<start>_games.csv> [--season 2026] [--end YYYY-MM-DD]
//        [--model-version v4] [--from YYYY-MM-DD | --all-dates] [--dry-run]
//
// The ML service on the 24/7 PC calls this with --push (live_projections.py), from this repo's folder.
// Only games from today (Eastern) on are uploaded unless --from or --all-dates says otherwise: earlier games already
// tipped and keep the projection uploaded before they did. run_at is the file's modified time, so re-importing the
// same file changes nothing. Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.
const path = require("node:path");
const fs = require("node:fs");
require("dotenv").config({ path: path.join(__dirname, "..", ".env.local") });
const { parse } = require("csv-parse/sync");
const { createClient } = require("@supabase/supabase-js");

function parseArgs(argv) {
  const args = { file: null, season: 2026, end: null, modelVersion: "v4", from: undefined, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) throw new Error(`${arg} needs a value`);
      i += 1;
      return next;
    };
    if (arg === "--season") args.season = Number(value());
    else if (arg === "--end") args.end = value();
    else if (arg === "--model-version") args.modelVersion = value();
    else if (arg === "--from") args.from = value();
    else if (arg === "--all-dates") args.from = null;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
    else if (!args.file) args.file = arg;
    else throw new Error(`Unexpected argument ${arg}`);
  }
  if (!args.file) throw new Error("Usage: node scripts/import-projections.js <games.csv> [--season 2026] [--end YYYY-MM-DD] [--dry-run]");
  if (!Number.isInteger(args.season)) throw new Error("--season must be a year");
  for (const [name, date] of [["--end", args.end], ["--from", args.from]]) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${name} must be YYYY-MM-DD`);
  }
  return args;
}

const easternToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { projectionRows } = await import("../lib/projections.mjs");
  const csv = parse(fs.readFileSync(args.file), { columns: true, bom: true, skip_empty_lines: true });
  const runAt = fs.statSync(args.file).mtime.toISOString();
  const fromDate = args.from === undefined ? easternToday() : args.from;
  const { rows, skipped } = projectionRows(csv, { season: args.season, modelVersion: args.modelVersion, runAt, fromDate, toDate: args.end });
  console.log(`${path.basename(args.file)}: ${rows.length} projections${fromDate ? ` from ${fromDate}` : ""}, run ${runAt}`);
  if (skipped.length) console.log(`  skipped ${skipped.length} unreadable row(s): ${skipped.slice(0, 10).join(", ")}`);
  if (args.dryRun || rows.length === 0) return;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in .env.local");
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("player_projections")
      .upsert(rows.slice(i, i + 500), { onConflict: "player_id,game_id,model_version,run_at" });
    if (error) throw new Error(`Upload failed: ${error.message}`);
  }
  console.log(`  uploaded ${rows.length} rows to player_projections`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
