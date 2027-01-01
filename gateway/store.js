/** Accounts, sessions, company directory, connected functions, saved views and audit. One SQLite file. */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { BloomError, createDirectory, makeInstrument } from "../docs/shared/bloom-core.js";
import { openDatabase, transaction } from "../docs/shared/bloom-service.js";

const derive = promisify(scrypt);
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
export const ROLES = ["reader", "editor", "admin"];
export const SESSION_MS = 12 * 3600 * 1000;
const hash = (token) => createHash("sha256").update(token).digest("hex");
const invalid = (message, field) => new BloomError("INVALID_INPUT", message, { field });

export async function openStore(path, mode, now = Date.now) {
  const db = await openDatabase(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace(one INTEGER PRIMARY KEY CHECK(one=1), mode TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY COLLATE NOCASE, salt BLOB NOT NULL, digest BLOB NOT NULL, role TEXT NOT NULL,
      created TEXT NOT NULL, prefs TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE REFERENCES users(name) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS instruments(key TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS functions(id TEXT PRIMARY KEY, url TEXT NOT NULL, key TEXT NOT NULL, manifest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshots(id TEXT NOT NULL, query TEXT NOT NULL, at TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(id, query));
    CREATE TABLE IF NOT EXISTS audit(n INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);`);
  const saved = db.prepare("SELECT mode FROM workspace").get();
  if (saved && saved.mode !== mode) { db.close(); throw new Error(`This folder holds a ${saved.mode} workspace. Use a separate folder for ${mode} data.`); }
  if (!saved) db.prepare("INSERT INTO workspace VALUES(1,?)").run(mode);

  const stamp = () => new Date(now()).toISOString();
  const audit = (actor, action, detail = "") => {
    db.prepare("INSERT INTO audit(at,actor,action,detail) VALUES(?,?,?,?)").run(stamp(), actor, action, String(detail).slice(0, 300));
    db.prepare("DELETE FROM audit WHERE n <= (SELECT max(n) FROM audit) - 10000").run();
  };
  const admins = () => db.prepare("SELECT count(*) AS n FROM users WHERE role='admin'").get().n;
  const findUser = (name) => db.prepare("SELECT * FROM users WHERE name=?").get(String(name));
  const keepAnAdmin = (name, role) => {
    if (findUser(name)?.role === "admin" && role !== "admin" && admins() === 1) throw new BloomError("CONFLICT", "Bloom needs at least one administrator");
  };
  const digest = (password, salt) => derive(password.normalize("NFKC"), salt, 32, COST);
  const blank = randomBytes(16);

  const users = {
    count: () => db.prepare("SELECT count(*) AS n FROM users").get().n,
    list: () => db.prepare("SELECT name, role, created FROM users ORDER BY name").all().map((u) => ({ ...u })),
    /** Creates an account or changes its password and role. Ends that person's sessions. */
    async put(name, password, role) {
      if (typeof name !== "string" || !/^[A-Za-z0-9_.-]{2,40}$/.test(name)) throw invalid("Use 2 to 40 letters, digits, dots or dashes for the name", "name");
      if (!ROLES.includes(role)) throw invalid("Choose reader, editor or admin", "role");
      if (typeof password !== "string" || password.length < 10 || password.length > 200) throw invalid("Use a password of 10 to 200 characters", "password");
      keepAnAdmin(name, role);
      const salt = randomBytes(16), d = await digest(password, salt);
      transaction(db, () => {
        keepAnAdmin(name, role);
        db.prepare(`INSERT INTO users(name,salt,digest,role,created) VALUES(?,?,?,?,?)
          ON CONFLICT(name) DO UPDATE SET salt=excluded.salt, digest=excluded.digest, role=excluded.role`).run(name, salt, d, role, stamp());
        db.prepare("DELETE FROM sessions WHERE name=?").run(name);
      });
    },
    async check(name, password) {
      const user = typeof name === "string" ? findUser(name) : undefined;
      const d = await digest(String(password ?? "").slice(0, 200), user?.salt ?? blank);
      return user && timingSafeEqual(d, user.digest) ? { name: user.name, role: user.role } : null;
    },
    remove(name) {
      if (!findUser(name)) throw new BloomError("NOT_FOUND", "There is no such account");
      keepAnAdmin(name, null);
      db.prepare("DELETE FROM users WHERE name=?").run(name);
    },
    prefs: (name) => JSON.parse(findUser(name)?.prefs ?? "{}"),
    setPrefs: (name, prefs) => db.prepare("UPDATE users SET prefs=? WHERE name=?").run(JSON.stringify(prefs), name),
  };
  const sessions = {
    create(name) {
      const token = randomBytes(32).toString("base64url"), expires = now() + SESSION_MS;
      db.prepare("DELETE FROM sessions WHERE expires<=?").run(now());
      db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash(token), name, expires);
      return { token, expires };
    },
    find: (token) => {
      const row = token && db.prepare("SELECT users.name, users.role FROM sessions JOIN users ON users.name=sessions.name WHERE sessions.digest=? AND expires>?").get(hash(token), now());
      return row ? { name: row.name, role: row.role } : null;
    },
    end: (token) => db.prepare("DELETE FROM sessions WHERE digest=?").run(hash(token)),
  };

  let directory = createDirectory(db.prepare("SELECT body FROM instruments").all().map((r) => JSON.parse(r.body)));
  const instruments = {
    get directory() { return directory; },
    put(rows) {
      if (!Array.isArray(rows) || !rows.length || rows.length > 10000) throw new BloomError("INVALID_INPUT", "Send a list of 1 to 10,000 companies");
      const merged = new Map(directory.list.map((i) => [i.key, i]));
      const items = rows.map((raw, n) => {
        try {
          const item = makeInstrument(raw);
          if (item.sample !== (mode === "sample")) throw invalid(mode === "sample" ? "This sample workspace accepts SAMPLE companies only" : "Sample companies cannot join a live workspace", "key");
          return item;
        } catch (e) { throw e instanceof BloomError ? new BloomError(e.code, `Row ${n + 1}: ${e.message}`, { ...e.details, index: n }) : e; }
      });
      for (const i of items) merged.set(i.key, i);
      const next = createDirectory([...merged.values()]);
      const put = db.prepare("INSERT INTO instruments VALUES(?,?) ON CONFLICT(key) DO UPDATE SET body=excluded.body");
      transaction(db, () => items.forEach((i) => put.run(i.key, JSON.stringify(i))));
      directory = next;
      return items.length;
    },
    remove(key) {
      if (!db.prepare("DELETE FROM instruments WHERE key=?").run(key).changes) throw new BloomError("NOT_FOUND", "There is no such company");
      directory = createDirectory(directory.list.filter((i) => i.key !== key));
    },
  };
  const functions = {
    list: () => db.prepare("SELECT * FROM functions ORDER BY id").all().map((r) => ({ id: r.id, url: r.url, key: r.key, manifest: JSON.parse(r.manifest) })),
    put: (f) => db.prepare(`INSERT INTO functions VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url, key=excluded.key, manifest=excluded.manifest`).run(f.id, f.url, f.key, JSON.stringify(f.manifest)),
    remove: (id) => transaction(db, () => { db.prepare("DELETE FROM snapshots WHERE id=?").run(id); return db.prepare("DELETE FROM functions WHERE id=?").run(id).changes > 0; }),
  };
  const snapshots = {
    put(id, query, body) {
      db.prepare("INSERT INTO snapshots VALUES(?,?,?,?) ON CONFLICT(id,query) DO UPDATE SET at=excluded.at, body=excluded.body").run(id, query, stamp(), body);
      db.prepare("DELETE FROM snapshots WHERE id=? AND query NOT IN (SELECT query FROM snapshots WHERE id=? ORDER BY at DESC LIMIT 200)").run(id, id);
    },
    get: (id, query) => db.prepare("SELECT at, body FROM snapshots WHERE id=? AND query=?").get(id, query),
    clear: (id) => db.prepare("DELETE FROM snapshots WHERE id=?").run(id),
  };
  return {
    mode, users, sessions, instruments, functions, snapshots, audit,
    auditLog: () => db.prepare("SELECT at, actor, action, detail FROM audit ORDER BY n DESC LIMIT 200").all().map((r) => ({ ...r })),
    close: () => db.close(),
  };
}
