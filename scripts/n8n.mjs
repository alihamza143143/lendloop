#!/usr/bin/env node
// Runs n8n locally with npx (no Docker needed) using the settings LendLoop's
// workflows rely on. Secrets are read from .env.n8n (gitignored), never from
// the workflow files.
//
//   node scripts/n8n.mjs start     start n8n on http://localhost:5678
//   node scripts/n8n.mjs import    import n8n/workflows/*.json (run while n8n is stopped)
//   node scripts/n8n.mjs publish   publish the three workflows (n8n picks it up within ~15 s)
//   node scripts/n8n.mjs export    export all workflows to n8n/export/ for review
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const N8N_VERSION = "2.50.11";
const envFile = path.join(root, ".env.n8n");

if (!fs.existsSync(envFile)) {
  console.error("Missing .env.n8n. Copy .env.n8n.example to .env.n8n and fill it in.");
  process.exit(1);
}
process.loadEnvFile(envFile);

const env = {
  ...process.env,
  N8N_USER_FOLDER: path.join(root, "n8n-data"),
  N8N_PORT: "5678",
  GENERIC_TIMEZONE: "UTC",
  // The Code nodes use Node's crypto for HMAC and read the shared secret
  // from the environment. Both are off by default in n8n; we allow exactly these.
  NODE_FUNCTION_ALLOW_BUILTIN: "crypto",
  N8N_BLOCK_ENV_ACCESS_IN_NODE: "false",
  // Mock notifications are console.log lines from Code nodes.
  CODE_ENABLE_STDOUT: "true",
  N8N_DIAGNOSTICS_ENABLED: "false",
  N8N_PERSONALIZATION_ENABLED: "false",
};

const commands = {
  start: [["start"]],
  import: [["import:workflow", "--separate", `--input=${path.join(root, "n8n", "workflows")}`]],
  publish: [
    // The error workflow must be published too, or n8n won't run it on failures.
    ["publish:workflow", "--id=lendloopErrors01"],
    ["publish:workflow", "--id=lendloopNotify01"],
    ["publish:workflow", "--id=lendloopOverdue1"],
  ],
  export: [
    ["export:workflow", "--all", "--separate", "--pretty", `--output=${path.join(root, "n8n", "export")}`],
  ],
};

const which = process.argv[2] ?? "start";
if (!commands[which]) {
  console.error(`Unknown command "${which}". Use: ${Object.keys(commands).join(", ")}`);
  process.exit(1);
}

for (const args of commands[which]) {
  const code = await new Promise((resolve) => {
    const child = spawn("npx", ["-y", `n8n@${N8N_VERSION}`, ...args], {
      env,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("exit", resolve);
  });
  if (code !== 0) process.exit(code ?? 1);
}
