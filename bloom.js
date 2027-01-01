#!/usr/bin/env node
/**
 * Starts Bloom.
 *   node bloom.js demo     sample companies and sample data, signs you in
 *   node bloom.js start    your own empty workspace
 * Functions found in sibling folders (../bloom-technical-analysis and so on) start and connect automatically.
 * Options: --port 8300  --lan  --state FOLDER  --only 01,04  --no-open
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { listen } from "./docs/shared/bloom-service.js";
import { createGateway } from "./gateway/app.js";
import { openStore } from "./gateway/store.js";

const ROOT = import.meta.dirname;
const read = (file) => JSON.parse(readFileSync(file, "utf8"));

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: "string", default: process.env.PORT ?? "8300" }, state: { type: "string", default: process.env.STATE },
      lan: { type: "boolean", default: process.env.BIND === "0.0.0.0" }, only: { type: "string" }, "no-open": { type: "boolean", default: false }, help: { type: "boolean", default: false },
    },
  });
  const command = positionals[0] ?? "start", port = Number(values.port);
  if (values.help || !["demo", "start"].includes(command) || positionals.length > 1) {
    console.log("node bloom.js demo | start  [--port 8300] [--lan] [--state FOLDER] [--only 01,04] [--no-open]");
    process.exit(values.help ? 0 : 2);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65000) throw new Error("Choose a port from 1 to 65000");
  const mode = command === "demo" ? "sample" : "live";
  return { ...values, port, mode, state: resolve(values.state ?? join(ROOT, ".bloom", mode)), only: values.only?.split(",") };
}

/** Each local function keeps one random key, stored beside the workspace. */
function localKeys(state) {
  const file = join(state, "keys.json");
  const keys = existsSync(file) ? read(file) : {};
  return (id) => {
    if (!keys[id]) { keys[id] = randomBytes(32).toString("base64url"); writeFileSync(file, JSON.stringify(keys), { mode: 0o600 }); }
    return keys[id];
  };
}
function findLocal(only) {
  return read(join(ROOT, "docs", "catalog.json")).map((c) => ({ ...c, dir: resolve(ROOT, "..", c.repository) }))
    .filter((c) => (!only || only.includes(c.id)) && existsSync(join(c.dir, "bloom.json")) && existsSync(join(c.dir, "server.js")));
}

async function main() {
  const o = options();
  mkdirSync(o.state, { recursive: true, mode: 0o700 });
  const store = await openStore(join(o.state, "gateway.db"), o.mode);
  if (o.mode === "sample" && !store.instruments.directory.list.length) store.instruments.put(read(join(ROOT, "docs/shared/sample-instruments.json")));
  let demoPassword = null;
  if (o.mode === "sample") await store.users.put("demo", (demoPassword = randomBytes(9).toString("base64url")), "admin");
  const setupCode = store.users.count() ? null : randomBytes(12).toString("base64url");
  const https = (process.env.PUBLIC_URL ?? "").startsWith("https://");
  const gateway = createGateway({ store, setupCode, secure: https, proxy: https, log: (e) => console.error(e) });
  await listen(gateway.server, o.port, o.lan ? "0.0.0.0" : "127.0.0.1");

  const children = new Map(), key = localKeys(o.state);
  let closing = false;
  const launch = (f, restarts = 0) => {
    const began = Date.now();
    const child = spawn(process.execPath, ["server.js"], {
      cwd: f.dir, stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, PORT: String(o.port + Number(f.id)), BIND: "127.0.0.1", SERVICE_KEY: key(f.id), MODE: o.mode, DB: join(o.state, `${f.id}.db`) },
    });
    children.set(f.id, child);
    child.on("exit", () => {
      if (closing) return;
      const again = Date.now() - began > 60000 ? 0 : restarts + 1;
      if (again > 3) { children.delete(f.id); return console.log(`${f.id} ${f.title} stopped. The rest of Bloom keeps working.`); }
      setTimeout(() => !closing && launch(f, again), 500 * 2 ** again);
    });
  };
  const local = findLocal(o.only);
  for (const f of local) launch(f);
  const connecting = Promise.all(local.map(async (f) => {
    const url = `http://127.0.0.1:${o.port + Number(f.id)}`;
    for (let i = 0, last; ; i++) {
      try { await gateway.connect({ url, key: key(f.id) }); return console.log(`Connected ${f.id} ${f.title}`); } catch (e) { last = e; }
      if (closing) return;
      if (i >= 40 || !children.has(f.id) || last.code === "INVALID_INPUT") return console.log(`Could not connect ${f.id} ${f.title}: ${last.message}`);
      await new Promise((r) => setTimeout(r, 250));
    }
  }));
  // A slow function should not keep the dashboard waiting.
  await Promise.race([connecting, new Promise((r) => setTimeout(r, 4000))]);

  const hash = setupCode ? `#/setup/${setupCode}` : "";
  const link = `http://localhost:${o.port}/${hash}`;
  console.log(`\nBloom is ready: ${link}`);
  if (demoPassword) console.log(`Sign in as demo with the password ${demoPassword}`);
  if (o.lan) {
    const ips = Object.values(networkInterfaces()).flat().filter((n) => n.family === "IPv4" && !n.internal).map((n) => n.address);
    for (const ip of ips) console.log(`On a phone or tablet on the same Wi-Fi: http://${ip}:${o.port}/${hash}`);
    console.log("This connection is not encrypted. Use it only on a network you trust.");
  } else console.log("To use it on a phone on the same Wi-Fi, start again with --lan");
  console.log("Press Ctrl+C to stop.");
  if (!o["no-open"] && process.stdout.isTTY) {
    const [cmd, args] = process.platform === "darwin" ? ["open", [link]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", link]] : ["xdg-open", [link]];
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  }
  const end = () => {
    if (closing) return;
    closing = true;
    for (const c of children.values()) c.kill();
    gateway.server.close(() => { store.close(); process.exit(0); });
    gateway.server.closeAllConnections();
  };
  process.on("SIGINT", end);
  process.on("SIGTERM", end);
}
main().catch((e) => {
  console.error(e.code === "EADDRINUSE" ? "That port is in use. Try another with --port 8400" : e.message);
  process.exit(1);
});
