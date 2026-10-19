#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { readFile } from "node:fs/promises";
import { planSetup, applySetup, parseEnv } from "./setup.mjs";
import { createKeenServer } from "../dist/server.js";

const [command, ...args] = process.argv.slice(2);
const flags = {};
for (let i=0;i<args.length;i++) {
  if (["--host","--site","--hostname"].includes(args[i]) && args[i+1]) flags[args[i].slice(2)] = args[++i];
  else if (args[i] === "--yes") flags.yes = true;
  else { console.error("Unknown option. Never pass a secret key as a command-line argument; use KEEN_CRAWLER_KEY."); process.exit(1); }
}
let muted = false;
const output = new Writable({write(chunk, encoding, done) { if (!muted) process.stdout.write(chunk, encoding); done(); }});
const rl = createInterface({input:process.stdin,output,terminal:!!process.stdin.isTTY});
async function ask(prompt, secret=false) {
  if (!process.stdin.isTTY) throw new Error("Non-interactive setup requires environment variables and --hostname --yes.");
  const answer = rl.question(prompt); muted=secret;
  try { return (await answer).trim(); } finally { muted=false; if (secret) console.log(); }
}
try {
  if (!['setup','check'].includes(command)) {
    console.log("keen setup [--host URL] [--site PUBLIC_ID] --hostname DOMAIN [--yes]\nkeen check --hostname DOMAIN\nCreate an ingestion-only key in Keen → Settings → Installation. Secrets use KEEN_CRAWLER_KEY, never command-line flags.");
  } else {
    const localEnv = parseEnv(await readFile('.env.local','utf8').catch(()=>''));
    const options = {host:flags.host || process.env.KEEN_COLLECTOR_URL || localEnv.KEEN_COLLECTOR_URL,site:flags.site || process.env.KEEN_SITE_ID || localEnv.KEEN_SITE_ID,
      key:process.env.KEEN_CRAWLER_KEY || localEnv.KEEN_CRAWLER_KEY,hostname:flags.hostname};
    if (!options.host) options.host = await ask("Collector URL (HTTPS, or localhost): ");
    if (!options.site) options.site = await ask("Public site ID: ");
    if (!options.hostname) options.hostname = await ask("Registered website hostname (no protocol/port): ");
    if (!options.key) options.key = await ask("Server ingestion key (hidden): ",true);
    if (command === 'check') {
      const result = await createKeenServer(options).checkConnection(options.hostname);
      if (!result.ok || !result.connected) throw new Error(`Connection failed (${result.code ?? 'invalid_response'}).`);
      console.log("Collector authenticated. No traffic was generated. Check the dashboard for runtime coverage.");
    } else {
      const plan = await planSetup(process.cwd(),options);
      console.log(`Will add ${plan.target}, server-only values in .env.local, and a .gitignore rule. Existing browser tracking is unchanged.`);
      console.log("Requests are classified automatically. IP verification remains off until you configure a trusted clientIP resolver for your host.");
      if (!flags.yes && (await ask("Apply these changes? [y/N] ")).toLowerCase() !== 'y') { console.log("Cancelled; no files changed."); }
      else {
        await applySetup(plan);
        console.log("Next.js crawler reporting installed. Restart Next.js and open a page. Add these server-only environment values to your hosting project before deploying.");
        console.log("No browser tracking installed yet? Keep/add the existing KeenAnalytics component from keen-analytics/react. Never expose KEEN_CRAWLER_KEY as NEXT_PUBLIC_.");
      }
    }
  }
} catch(error) { console.error(error.message); process.exitCode=1; }
finally { rl.close(); }
