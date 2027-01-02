#!/usr/bin/env node

/**
 * Continuous Walkthrough Suite Runner (AlEemaan)
 *
 * Automates:
 * 1. Dedicated walkthrough database reset and migration (wip_aleemaan_walkthrough).
 * 2. Dedicated web server startup with in-app dev tools / mail inbox enabled.
 * 3. Execution of the unbroken Playwright walkthrough recording (one pass; WALKTHROUGH_PASS, WALKTHROUGH_MODE=recon|strict).
 * 4. Invocation of report.mjs to generate video, VTT, chapters, and captioned PDF.
 */

import { spawn } from "child_process";
import http from "http";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import {
  assertCurrentDatabase,
  assertLocalDatabaseHost,
  assertNoOtherConnections,
  assertWalkthroughDbName,
  generateSetupToken,
} from "./safety.mjs";
import { outputRoot } from "./paths.mjs";
import { clearStaleEvidence } from "./stale.mjs";
import { checkpointFile, clearCheckpoints, dumpArgs, mfaKeyFor, parseResume, restoreArgs, startCheckpointServer } from "./checkpoint.mjs";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env - fine
}
// The journey is written for AlEemaan (its branches, the name of its portal), whatever school the developer's .env names (task 0196).
process.env.NEXT_PUBLIC_SCHOOL = "aleemaan";

const PORT = process.env.WALKTHROUGH_PORT || "3320";
const DEFAULT_DB_NAME = process.env.WALKTHROUGH_DB_NAME || "wip_aleemaan_walkthrough";

function resolveWalkthroughDbUrl() {
  if (process.env.WALKTHROUGH_DATABASE_URL) {
    return process.env.WALKTHROUGH_DATABASE_URL;
  }
  const base = process.env.DATABASE_URL || "postgresql://aleemaan:aleemaan@localhost:5434/aleemaan";
  const url = new URL(base);
  url.pathname = `/${DEFAULT_DB_NAME}`;
  return url.toString();
}

const DATABASE_URL = resolveWalkthroughDbUrl();
const parsedUrl = new URL(DATABASE_URL);
// The database that is dropped is the one the server and the migrations will use: its name comes from the URL, never from a second setting that could disagree with it.
const DB_NAME = decodeURIComponent(parsedUrl.pathname.slice(1));
const DB_HOST = parsedUrl.hostname;
const DB_PORT = parsedUrl.port || "5434";
const DB_USER = parsedUrl.username || "aleemaan";

// The client tools (createdb, dropdb, psql) take the password from PGPASSWORD, not from a URL.
const PG_ENV = { PGPASSWORD: decodeURIComponent(parsedUrl.password) };

/// Runs a command and returns what it printed. For short, read-only answers such as `select current_database()`.
function captureCmd(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { env: { ...process.env, ...PG_ENV }, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`${cmd} exited with code ${code}`))));
  });
}

async function runCmd(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    console.log(`> ${cmd} ${args.join(" ")}`);
    const proc = spawn(cmd, args, {
      stdio: "inherit",
      env: { ...process.env, ...PG_ENV, ...env },
    });
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with code ${code}`));
    });
  });
}

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(url, (res) => {
          if (res.statusCode && res.statusCode < 500) resolve();
          else reject(new Error(`Status ${res.statusCode}`));
        });
        req.on("error", reject);
        req.setTimeout(2000, () => {
          req.destroy();
          reject(new Error("Timeout"));
        });
      });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms.`);
}

async function main() {
  console.log("=== ALEEMAAN: PRODUCT WALKTHROUGH RUNNER ===");
  console.log(`Port: ${PORT}`);
  console.log(`Database: ${DB_NAME} on ${DB_HOST}:${DB_PORT}`);

  // A recon saves the database at the end of every chapter and a later recon can resume from one (section 6.16 of task 0033). Never a strict run, which is the whole journey.
  const MODE = process.env.WALKTHROUGH_MODE || "strict";
  const PASS = process.env.WALKTHROUGH_PASS || "desktop-light";
  const passDir = path.join(outputRoot(), PASS);
  const resume = parseResume(process.env, MODE); // throws for a strict run, or when only one of the two settings is given
  const checkpointing = MODE === "recon";
  const resumeFile = resume.after ? checkpointFile(passDir, resume.after) : null;
  if (resumeFile && !fs.existsSync(resumeFile)) {
    throw new Error(
      `No checkpoint after "${resume.after}" at ${resumeFile}: run a whole recon first (it saves one after every chapter that ends without stopping).`,
    );
  }
  if (resume.after) console.log(`Resuming after "${resume.after}", running: ${resume.only.join(", ")}`);
  // a whole recon starts the saves again (and makes the key their two-step secrets are encrypted with); a resumed one reads that key
  if (checkpointing && !resume.after) clearCheckpoints(passDir);
  const mfaKey = checkpointing ? mfaKeyFor(passDir, { create: !resume.after }) : null;

  // 0. This script drops and recreates a database: be certain which one, before anything is touched.
  assertWalkthroughDbName(DB_NAME);
  assertLocalDatabaseHost(DATABASE_URL);
  const connections = await captureCmd("psql", [
    "-h",
    DB_HOST,
    "-p",
    DB_PORT,
    "-U",
    DB_USER,
    "-d",
    "postgres",
    "-tAc",
    `select count(*) from pg_stat_activity where datname = '${DB_NAME}'`,
  ]); // DB_NAME is safe in a string: assertWalkthroughDbName allows only lower case, digits and underscores
  assertNoOtherConnections(connections, DB_NAME);

  // 1. Prepare Dedicated Walkthrough Database
  console.log("\n[1/4] Preparing dedicated database from scratch...");
  await runCmd("dropdb", ["-h", DB_HOST, "-p", DB_PORT, "-U", DB_USER, "--if-exists", DB_NAME]);
  await runCmd("createdb", ["-h", DB_HOST, "-p", DB_PORT, "-U", DB_USER, DB_NAME]);

  // The first write is the migration: confirm what the connection really points at, with no seed and nothing else in the database.
  assertCurrentDatabase(DB_NAME, await captureCmd("psql", [DATABASE_URL, "-tAc", "select current_database()"]));

  if (resumeFile) {
    console.log(`Restoring the checkpoint after "${resume.after}"...`);
    await runCmd("pg_restore", restoreArgs({ host: DB_HOST, port: DB_PORT, user: DB_USER, db: DB_NAME, file: resumeFile }));
  }
  // after a restore this only applies a migration that dev gained since the save, and does nothing otherwise
  console.log("Deploying migrations to walkthrough database...");
  await runCmd("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    DATABASE_URL,
  });

  // 2. Build (its own folder, so a dev server or another build is never touched) and start the web server
  console.log(`\n[2/4] Starting server on port ${PORT}...`);
  // Everything secret is made for this run, kept in this process and the server's environment, and never printed: the setup wizard's token, the sign-in secret, the key for two-step
  // verification, the payment stand-in's key and the dev tools' token. The server is shaped like the harness's dev-tools server (staging, the in-app mail inbox, mock payments).
  const SETUP_TOKEN = generateSetupToken();
  const DEV_TOOLS_TOKEN = crypto.randomBytes(18).toString("hex");
  const DIST_DIR = ".next-walk";
  const serverEnv = {
    ...process.env,
    PORT,
    DATABASE_URL,
    DATABASE_URL_POOLED: "", // a pooled address in the shell or `.env` must never decide which database this server uses (task 0077)
    NEXT_DIST_DIR: DIST_DIR,
    NODE_ENV: "production",
    APP_URL: `http://localhost:${PORT}`,
    APP_ENV: "staging",
    DEV_TOOLS: "true",
    DEV_TOOLS_TOKEN,
    SETUP_TOKEN,
    EMAIL_TRANSPORT: "",
    RESEND_API_KEY: "",
    PWNED_PASSWORD_CHECK: "off",
    CLIENT_IP_HEADER: "x-real-ip",
    TRUSTED_PROXY_HOPS: "1",
    SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
    MFA_ENCRYPTION_KEY: mfaKey ?? crypto.randomBytes(32).toString("base64"),
    FORCE_MOCK_PAYSTACK: "true",
    ALLOW_MOCK_PAYMENTS_IN_PRODUCTION: "true",
    PAYSTACK_SECRET_KEY: `sk_test_walkthrough_${crypto.randomBytes(12).toString("hex")}`,
    IMAGE_STORE: "memory",
    ALLOW_MEMORY_IMAGE_STORE_IN_PRODUCTION: "true",
  };

  const hasBuild = fs.existsSync(path.resolve(process.cwd(), DIST_DIR, "BUILD_ID"));
  if (!hasBuild || process.env.WALKTHROUGH_REBUILD) {
    console.log(`Building into ${DIST_DIR} (a production build, as the specification asks)...`);
    // The build does not need a database; it must not be handed a developer's own.
    await runCmd("pnpm", ["build"], { NEXT_DIST_DIR: DIST_DIR, DATABASE_URL, DATABASE_URL_POOLED: "", NODE_ENV: "production" });
  }
  const serverCmd = "start";
  console.log(`Starting Next.js using 'next ${serverCmd}' from ${DIST_DIR}...`);

  const serverProc = spawn("pnpm", ["exec", "next", serverCmd, "-p", PORT], {
    env: serverEnv,
    stdio: "pipe",
  });

  serverProc.stdout.on("data", (d) => process.stdout.write(`[server] ${d}`));
  serverProc.stderr.on("data", (d) => process.stderr.write(`[server-err] ${d}`));

  const cleanup = () => {
    try {
      serverProc.kill("SIGTERM");
    } catch {
      // ignore
    }
  };
  process.on("exit", cleanup);
  process.on("SIGINT", () => {
    cleanup();
    process.exit(1);
  });

  console.log("Waiting for web server to be ready...");
  await waitForServer(`http://localhost:${PORT}`);
  console.log("Web server is healthy and responding!");

  // 3. Execute Continuous Walkthrough Suite
  // The previous run's findings and timeline go first: a run that fails before the tests write anything must not show them as its own result.
  const removed = clearStaleEvidence(outputRoot(), PASS);
  console.log(`Removed ${removed} file(s) of the previous run's verdict (findings, observations, timeline, failure screenshots).`);
  console.log("\n[3/4] Launching Playwright Continuous Walkthrough recording...");
  // While the tests run, answer the walk's requests to save the database at the end of a chapter (a recon only: a strict run asks for nothing).
  const checkpoints = checkpointing
    ? startCheckpointServer(passDir, async (chapter) => {
        const file = checkpointFile(passDir, chapter);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const partial = `${file}.partial`;
        await runCmd("pg_dump", dumpArgs({ host: DB_HOST, port: DB_PORT, user: DB_USER, db: DB_NAME, file: partial }));
        fs.renameSync(partial, file);
        fs.writeFileSync(
          file.replace(/\.dump$/, ".json"),
          JSON.stringify({ chapter, savedAt: new Date().toISOString(), database: DB_NAME }, null, 2),
        );
        console.log(`Checkpoint saved after "${chapter}".`);
      })
    : null;
  try {
    await runCmd("pnpm", ["exec", "playwright", "test", "--config=playwright.walkthrough.config.ts", `--project=${PASS}`], {
      WALKTHROUGH_OUTPUT_ROOT: outputRoot(),
      WALKTHROUGH_SETUP_TOKEN: SETUP_TOKEN,
      WALKTHROUGH_DEV_TOOLS_TOKEN: DEV_TOOLS_TOKEN,
      WALKTHROUGH_MODE: MODE,
      WALKTHROUGH_CHECKPOINTS: checkpointing ? "save" : "",
      WALKTHROUGH_PORT: PORT,
      WALKTHROUGH_BASE_URL: `http://localhost:${PORT}`,
    });
  } finally {
    checkpoints?.stop();
    cleanup();
  }

  // 4. Deliverables. Only a strict run produces them; a recon run's evidence is what the tests wrote (findings, observations, screenshots).
  if (MODE === "strict") {
    console.log("\n[4/4] Generating deliverables...");
    await runCmd("node", ["scripts/walkthrough-run/report.mjs"]);
  } else {
    console.log("\n[4/4] Recon run: no deliverables; read findings.md under the pass's evidence folder.");
  }

  console.log("\n=== WALKTHROUGH RUN COMPLETED SUCCESSFULLY ===");
}

main().catch((err) => {
  console.error("Walkthrough execution failed:", err);
  process.exit(1);
});
