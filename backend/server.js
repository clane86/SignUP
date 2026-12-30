// backend/server.js
const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const cors = require("cors");
const { Server } = require("socket.io");
const { v4: uuidv4 } = require("uuid");
const multer = require("multer");
const sqlite3 = require("sqlite3").verbose();

const { getDb, reloadFromFile, DB_PATH } = require("./db");

const app = express();
app.use(cors());
app.use(express.json());

const PUBLIC_BASE_URL = String(process.env.SIGNUP_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");

const uploadDir = path.join(process.env.SIGNUP_DATA_DIR || __dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });
const ledAssetDir = path.join(uploadDir, "led-assets");
fs.mkdirSync(ledAssetDir, { recursive: true });
const upload = multer({ dest: uploadDir });
const ledAssetUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, ledAssetDir),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(file.originalname || "").toLowerCase() || ".png";
      cb(null, `${uuidv4()}${safeExt === ".png" ? ".png" : safeExt}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const isPng = String(file.mimetype || "").toLowerCase() === "image/png" || /\.png$/i.test(file.originalname || "");
    cb(isPng ? null : new Error("PNG only"), isPng);
  },
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

/* ----------------- DB migrations (self-heal) ----------------- */
function ensureColumns() {
  const db = getDb();

  const ensureCol = (table, col, ddl) =>
    new Promise((resolve) => {
      db.all(`PRAGMA table_info(${table})`, (err, rows) => {
        if (err) {
          console.warn("PRAGMA failed:", table, err);
          return resolve();
        }
        const has = rows.some((r) => r.name === col);
        if (has) return resolve();
        db.run(`ALTER TABLE ${table} ADD COLUMN ${ddl}`, (e2) => {
          if (e2) console.warn(`ALTER TABLE ${table} add ${col} failed:`, e2);
          resolve();
        });
      });
    });

  return Promise.all([
    // displays LED support
    ensureCol("displays", "type", `type TEXT DEFAULT 'browser'`),
    ensureCol("displays", "endpoint", `endpoint TEXT DEFAULT ''`),
    ensureCol("displays", "configJson", `configJson TEXT DEFAULT ''`),

    // per-sign LED overrides
    ensureCol("display_signs", "ledConfigJson", `ledConfigJson TEXT DEFAULT ''`),

    // per-sign custom runtime
    ensureCol("display_signs", "useCustomRuntime", `useCustomRuntime INTEGER DEFAULT 0`),
    ensureCol("display_signs", "customRuntimeSec", `customRuntimeSec INTEGER`),
  ]);
}

/* ----------------- helpers ----------------- */
function mapDisplays(rows) {
  const displays = {};
  rows.forEach((row) => {
    displays[row.id] = {
      id: row.id,
      name: row.name,
      activeSignId: row.activeSignId || null,
      updatedAt: row.updatedAt,
      orderIndex: row.orderIndex ?? 0,

      // LED fields (may be missing in older DBs; ensureColumns() adds them)
      type: row.type || "browser",
      endpoint: row.endpoint || "",
      configJson: row.configJson || "",
    };
  });
  return displays;
}

function emitDisplaysList() {
  getDb().all(
    "SELECT * FROM displays ORDER BY orderIndex ASC, updatedAt DESC",
    [],
    (err, rows) => {
      if (err) return console.error("Error fetching displays:", err);
      io.emit("displays_update", mapDisplays(rows));
    }
  );
}

function getPlaylist(displayId, cb) {
  getDb().all(
    "SELECT * FROM display_signs WHERE displayId = ? ORDER BY orderIndex ASC, updatedAt DESC",
    [displayId],
    (err, rows) => {
      if (err) return cb(err);
      const list = rows.map((r) => ({
        id: r.id,
        displayId: r.displayId,
        signId: r.signId,
        name: r.name,
        message: r.message,
        textColor: r.textColor,
        bgColor: r.bgColor,
        fontFamily: r.fontFamily,
        orderIndex: r.orderIndex,
        updatedAt: r.updatedAt,
        ledConfigJson: r.ledConfigJson || "",
        useCustomRuntime: (r.useCustomRuntime || 0) ? 1 : 0,
        customRuntimeSec: r.customRuntimeSec != null ? Number(r.customRuntimeSec) : null,
      }));
      cb(null, list);
    }
  );
}

/* ----------------- LED helpers ----------------- */
function stripHtmlToText(html) {
  if (!html) return "";
  return String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function safeParseJson(str, fallback = {}) {
  try {
    if (!str) return fallback;
    const v = JSON.parse(str);
    return v && typeof v === "object" ? v : fallback;
  } catch {
    return fallback;
  }
}

function getPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24) throw new Error("PNG too small");
  const sig = buf.slice(0, 8).toString("hex");
  if (sig !== "89504e470d0a1a0a") throw new Error("Invalid PNG");
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height) throw new Error("Invalid PNG size");
  return { width, height };
}

function toPublicUrl(routePath) {
  const clean = `/${String(routePath || "").replace(/^\/+/, "")}`;
  return PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}${clean}` : clean;
}

function formatClockValue(config) {
  const timezone = String(config?.timezone || "UTC").trim() || "UTC";
  const format = String(config?.format || "HH:mm:ss").trim() || "HH:mm:ss";
  const date = new Date();

  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);
  } catch {
    throw new Error("invalid timezone");
  }

  const getPart = (type) => parts.find((p) => p.type === type)?.value || "00";
  const hh = getPart("hour");
  const mm = getPart("minute");
  const ss = getPart("second");

  if (format === "HH:mm") return `${hh}:${mm}`;
  if (format === "h:mm A") {
    const hour24 = Math.max(0, Math.min(23, Number(hh) || 0));
    const meridiem = hour24 >= 12 ? "PM" : "AM";
    const hour12 = hour24 % 12 || 12;
    return `${hour12}:${mm} ${meridiem}`;
  }
  return `${hh}:${mm}:${ss}`;
}

function normalizeLedText(rawText, multilineMode) {
  const t = String(rawText || "");

  // If the user explicitly wants newlines, keep them.
  if (String(multilineMode || "").toLowerCase() === "newline") return t;

  // Otherwise collapse newlines to spaces (classic LED scroll behavior)
  return t
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function sanitizeVariableKey(raw) {
  const key = String(raw || "").trim();
  return /^[A-Za-z0-9_.-]+$/.test(key) ? key : "";
}

function getRuntimeVariableItems() {
  return new Promise((resolve) => {
    getDb().all(
      "SELECT key, label, description, value, updatedAt FROM runtime_variables ORDER BY key ASC",
      [],
      (err, rows) => {
        if (err || !rows) return resolve([]);
        const out = [];
        rows.forEach((row) => {
          const key = sanitizeVariableKey(row.key);
          if (!key) return;
          out.push({
            key,
            label: row.label == null ? "" : String(row.label),
            description: row.description == null ? "" : String(row.description),
            value: row.value == null ? "" : String(row.value),
            updatedAt: row.updatedAt != null ? Number(row.updatedAt) : null,
          });
        });
        resolve(out);
      }
    );
  });
}

async function getRuntimeVariablesMap() {
  const items = await getRuntimeVariableItems();
  const out = {};
  items.forEach((row) => {
    out[row.key] = row.value;
  });
  return out;
}

function upsertRuntimeVariables(entries, cb) {
  const validEntries = (entries || [])
    .map((entry) => ({
      key: sanitizeVariableKey(entry.key),
      label: entry.label == null ? "" : String(entry.label),
      description: entry.description == null ? "" : String(entry.description),
      value: entry.value == null ? "" : String(entry.value),
    }))
    .filter((entry) => entry.key);

  if (!validEntries.length) return cb(null, []);

  const now = Date.now();
  const keys = validEntries.map((entry) => entry.key);
  const placeholders = keys.map(() => "?").join(", ");
  getDb().all(
    `SELECT key, label, description, value FROM runtime_variables WHERE key IN (${placeholders})`,
    keys,
    (readErr, rows) => {
      if (readErr) return cb(readErr);

      const existing = {};
      (rows || []).forEach((row) => {
        existing[row.key] = row;
      });

      const changedValueKeys = validEntries
        .filter((entry) => {
          const prev = existing[entry.key];
          if (!prev) return true;
          return String(prev.value ?? "") !== entry.value;
        })
        .map((entry) => entry.key);

      getDb().serialize(() => {
        const stmt = getDb().prepare(
          `
            INSERT INTO runtime_variables (key, label, description, value, updatedAt)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
              label = excluded.label,
              description = excluded.description,
              value = excluded.value,
              updatedAt = excluded.updatedAt
          `
        );

        let failed = false;
        validEntries.forEach((entry) => {
          if (failed) return;
          stmt.run([entry.key, entry.label, entry.description, entry.value, now], (err) => {
            if (err) failed = true;
          });
        });

        stmt.finalize((err) => {
          if (failed || err) return cb(err || new Error("Database error"));
          cb(null, validEntries.map((entry) => ({ ...entry, updatedAt: now })), changedValueKeys);
        });
      });
    }
  );
}

function getJsonPathValue(obj, pathExpr) {
  const parts = String(pathExpr || "")
    .trim()
    .replace(/^\$\.?/, "")
    .split(".")
    .filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(part)) {
      cur = cur[Number(part)];
      continue;
    }
    cur = cur[part];
  }
  return cur;
}

function addXmlChild(target, key, value) {
  if (!(key in target)) {
    target[key] = value;
    return;
  }
  if (Array.isArray(target[key])) {
    target[key].push(value);
    return;
  }
  target[key] = [target[key], value];
}

function parseXmlAttributes(rawAttrs) {
  const attrs = {};
  const src = String(rawAttrs || "");
  src.replace(/([A-Za-z_][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g, (_m, key, _q, dbl, sgl) => {
    attrs[key] = dbl != null ? dbl : (sgl != null ? sgl : "");
    return "";
  });
  return attrs;
}

function finalizeXmlNode(node) {
  const text = node.textParts.join("").replace(/\s+/g, " ").trim();
  const hasChildren = Object.keys(node.children).length > 0;
  const hasAttrs = Object.keys(node.attrs).length > 0;
  if (!hasChildren && !hasAttrs) return text;
  const out = { ...node.children };
  if (hasAttrs) out._attrs = node.attrs;
  if (text) out._text = text;
  return out;
}

function parseXmlToObject(xmlString) {
  const src = String(xmlString || "")
    .replace(/^\uFEFF/, "")
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const tokenRe = /<!\[CDATA\[[\s\S]*?\]\]>|<[^>]+>|[^<]+/g;
  const stack = [];
  let root = null;
  let match;

  while ((match = tokenRe.exec(src))) {
    const token = match[0];
    if (!token) continue;

    if (token.startsWith("<![CDATA[")) {
      const cdata = token.slice(9, -3);
      if (stack.length) stack[stack.length - 1].textParts.push(cdata);
      continue;
    }

    if (token.startsWith("<")) {
      if (/^<\//.test(token)) {
        const closed = stack.pop();
        if (!closed) continue;
        const value = finalizeXmlNode(closed);
        if (stack.length) {
          addXmlChild(stack[stack.length - 1].children, closed.name, value);
        } else {
          root = { [closed.name]: value };
        }
        continue;
      }

      if (/^<!/.test(token)) continue;

      const selfClosing = /\/>$/.test(token);
      const inner = token.slice(1, token.length - (selfClosing ? 2 : 1)).trim();
      if (!inner) continue;
      const spaceIdx = inner.search(/\s/);
      const name = (spaceIdx === -1 ? inner : inner.slice(0, spaceIdx)).trim();
      const rawAttrs = spaceIdx === -1 ? "" : inner.slice(spaceIdx + 1);
      const node = {
        name,
        attrs: parseXmlAttributes(rawAttrs),
        children: {},
        textParts: [],
      };
      if (selfClosing) {
        const value = finalizeXmlNode(node);
        if (stack.length) addXmlChild(stack[stack.length - 1].children, name, value);
        else root = { [name]: value };
      } else {
        stack.push(node);
      }
      continue;
    }

    if (stack.length) stack[stack.length - 1].textParts.push(token);
  }

  while (stack.length) {
    const closed = stack.pop();
    const value = finalizeXmlNode(closed);
    if (stack.length) addXmlChild(stack[stack.length - 1].children, closed.name, value);
    else root = { [closed.name]: value };
  }

  return root || {};
}

function renderRuntimeVariables(template, variables) {
  const src = String(template || "");
  if (!src.includes("{{")) return src;
  return src.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_m, key) => {
    if (!variables || !(key in variables)) return "";
    return String(variables[key] ?? "");
  });
}

async function getLedAssetMapByName() {
  const rows = await new Promise((resolve) => {
    getDb().all("SELECT id, name, filename FROM led_assets", [], (_err, rows) => resolve(rows || []));
  });
  const byName = new Map();
  rows.forEach((row) => {
    const key = String(row.name || "").trim().toLowerCase();
    if (!key) return;
    byName.set(key, row);
  });
  return byName;
}

async function buildLedSegments({ plainText, normalizedText, merged, effect }) {
  const inlinePattern = /\[\[\s*icon:([^\]]+?)\s*\]\]/gi;
  const hasInlineIcons = inlinePattern.test(String(plainText || ""));
  inlinePattern.lastIndex = 0;

  const segments = [];
  const addText = (value) => {
    const text = String(value || "");
    if (!text) return;
    segments.push({ type: "text", text });
  };
  const addIcon = (asset) => {
    if (!asset?.filename || !PUBLIC_BASE_URL) return;
    segments.push({
      type: "icon",
      assetId: asset.id,
      assetName: asset.name,
      assetUrl: `${PUBLIC_BASE_URL}/uploads/led-assets/${asset.filename}`,
    });
  };

  if (hasInlineIcons) {
    const assetMap = await getLedAssetMapByName();
    let last = 0;
    let match;
    while ((match = inlinePattern.exec(String(plainText || "")))) {
      addText(String(plainText || "").slice(last, match.index));
      const assetName = String(match[1] || "").trim().toLowerCase();
      addIcon(assetMap.get(assetName));
      last = match.index + match[0].length;
    }
    addText(String(plainText || "").slice(last));
  } else {
    const requestedContentMode = String(merged.contentMode || "text").toLowerCase();
    const contentMode = ["icon", "icon_text"].includes(requestedContentMode) ? requestedContentMode : "text";
    if (contentMode !== "text") {
      const assetId = String(merged.assetId || "").trim();
      if (assetId) {
        const asset = await new Promise((resolve) => {
          getDb().get("SELECT id, name, filename FROM led_assets WHERE id = ?", [assetId], (_e, row) => resolve(row || null));
        });
        if (asset?.filename && PUBLIC_BASE_URL) {
          addIcon(asset);
          if (contentMode === "icon_text" && normalizedText) addText(normalizedText);
        }
      }
    }
  }

  const filtered = segments.filter((seg) => seg.type === "icon" || String(seg.text || "").length > 0);
  const cleanedText = filtered
    .map((seg) => (seg.type === "text" ? seg.text : ""))
    .join("");

  return {
    segments: filtered,
    text: cleanedText || normalizedText || "",
    hasGraphicSegments: filtered.some((seg) => seg.type === "icon"),
  };
}

const countdowns = require("./countdowns");

function buildRenderedSignPayload(signRow, variables) {
  if (!signRow) return null;
  return {
    id: signRow.id,
    signId: signRow.signId,
    name: signRow.name,
    countdownSource: countdowns.sourceFor(signRow.message),
    message: renderRuntimeVariables(signRow.message, variables),
    textColor: signRow.textColor,
    bgColor: signRow.bgColor,
    fontFamily: signRow.fontFamily,
    updatedAt: signRow.updatedAt,
  };
}

async function emitDisplayPlayRendered(displayId, signRow) {
  const variables = await getRuntimeVariablesMap();
  io.emit("display_play", { displayId, sign: buildRenderedSignPayload(signRow, variables) });
}

function signUsesAnyVariable(signRow, changedKeys) {
  if (!signRow) return false;
  const message = String(signRow.message || "");
  if (!message.includes("{{")) return false;
  const keys = Array.isArray(changedKeys) ? changedKeys.filter(Boolean) : [];
  if (!keys.length) return true;
  return keys.some((key) => {
    const escaped = String(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`).test(message);
  });
}

function refreshActiveDisplays(changedKeys = null) {
  const keys = Array.isArray(changedKeys) ? changedKeys.filter(Boolean) : null;
  if (keys && !keys.length) return;
  getDb().all(
    `
      SELECT
        d.id AS displayId,
        d.type AS displayType,
        d.activeSignId,
        s.*
      FROM displays d
      JOIN display_signs s ON s.id = d.activeSignId
      WHERE d.activeSignId IS NOT NULL
    `,
    [],
    (err, rows) => {
      if (err || !rows) return;
      rows.forEach((row) => {
        if (!row.activeSignId) return;
        if (!signUsesAnyVariable(row, keys)) return;
        if ((row.displayType || "browser") === "led") {
          pushToLedIfConfigured(row.displayId, row);
          return;
        }
        emitDisplayPlayRendered(row.displayId, row).catch((e3) => console.warn("browser refresh emit failed:", e3));
      });
    }
  );
}

const variableSourcePollers = new Map(); // sourceId -> interval timer

function mapVariableSourceRow(row) {
  if (!row) return null;
  const type = row.type || "json_poll";
  const mappings = Array.isArray(safeParseJson(row.mappingsJson || "[]", []))
    ? safeParseJson(row.mappingsJson || "[]", [])
    : [];
  const config = safeParseJson(row.body || "", {});
  const lastKeys = Array.isArray(safeParseJson(row.lastKeysJson || "[]", []))
    ? safeParseJson(row.lastKeysJson || "[]", [])
    : [];
  const variableKeys = type === "clock_local"
    ? [sanitizeVariableKey(config.variableKey)].filter(Boolean)
    : mappings.map((m) => sanitizeVariableKey(m?.key)).filter(Boolean);
  return {
    id: row.id,
    name: row.name,
    type,
    enabled: !!row.enabled,
    url: row.url || "",
    method: row.method || "GET",
    headersJson: row.headersJson || "",
    body: row.body || "",
    intervalSec: type === "clock_local" ? 1 : Number(row.intervalSec || 300),
    mappingsJson: row.mappingsJson || "[]",
    mappings,
    config,
    variableKeys,
    createdAt: row.createdAt != null ? Number(row.createdAt) : null,
    updatedAt: row.updatedAt != null ? Number(row.updatedAt) : null,
    lastRunAt: row.lastRunAt != null ? Number(row.lastRunAt) : null,
    lastStatus: row.lastStatus || "",
    lastError: row.lastError || "",
    lastKeys,
  };
}

function formatMappedValue(rawValue, mapping) {
  const prefix = mapping?.prefix == null ? "" : String(mapping.prefix);
  const suffix = mapping?.suffix == null ? "" : String(mapping.suffix);
  const decimalsRaw = mapping?.decimals;
  let value = rawValue;

  if (decimalsRaw != null && rawValue != null && rawValue !== "") {
    const decimals = Math.max(0, Math.min(6, Number(decimalsRaw)));
    const num = Number(rawValue);
    if (Number.isFinite(decimals) && Number.isFinite(num)) {
      value = num.toFixed(decimals);
    }
  }

  if (value == null) return `${prefix}${suffix}`;
  return `${prefix}${String(value)}${suffix}`;
}

async function runVariableSource(sourceRow) {
  const source = mapVariableSourceRow(sourceRow);
  if (!source) return { ok: false, reason: "invalid-source" };

  const sourceType = source.type || "json_poll";
  const headers = safeParseJson(source.headersJson || "", {});
  const method = String(source.method || "GET").toUpperCase();
  const mappings = Array.isArray(source.mappings) ? source.mappings : [];

  try {
    let updates = [];
    if (sourceType === "clock_local") {
      const variableKey = sanitizeVariableKey(source.config?.variableKey);
      if (!variableKey) return { ok: false, reason: "invalid-source", error: "variable key required" };
      updates = [{
        key: variableKey,
        value: formatClockValue(source.config),
        label: source.config?.label == null ? "" : String(source.config.label),
        description: source.config?.description == null ? "" : String(source.config.description),
      }];
    } else {
      if (!source.url) return { ok: false, reason: "invalid-source", error: "url required" };
      const res = await fetch(source.url, {
        method,
        headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [String(k), String(v)])),
        ...(method !== "GET" && source.body ? { body: source.body } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = sourceType === "xml_poll"
        ? parseXmlToObject(await res.text())
        : await res.json();

      updates = mappings
        .map((mapping) => {
          const key = sanitizeVariableKey(mapping?.key);
          const pathExpr = String(mapping?.path || "").trim();
          if (!key || !pathExpr) return null;
          const val = getJsonPathValue(data, pathExpr);
          return {
            key,
            value: formatMappedValue(val, mapping),
            label: mapping?.label == null ? "" : String(mapping.label),
            description: mapping?.description == null ? "" : String(mapping.description),
          };
        })
        .filter(Boolean);
    }

    return await new Promise((resolve) => {
      upsertRuntimeVariables(updates, (err, saved, changedKeys) => {
        const now = Date.now();
        const lastStatus = err ? "error" : `ok:${saved.length}`;
        const lastError = err ? String(err.message || err) : "";
        const lastKeysJson = JSON.stringify(saved.map((entry) => entry.key));
        getDb().run(
          "UPDATE variable_sources SET lastRunAt = ?, lastStatus = ?, lastError = ?, lastKeysJson = ?, updatedAt = updatedAt WHERE id = ?",
          [now, lastStatus, lastError, lastKeysJson, source.id],
          () => {
            if (!err && changedKeys?.length) refreshActiveDisplays(changedKeys);
            resolve(err ? { ok: false, error: lastError } : { ok: true, updated: saved.length, keys: saved.map((entry) => entry.key) });
          }
        );
      });
    });
  } catch (e) {
    const now = Date.now();
    const msg = String(e.message || e);
    await new Promise((resolve) => {
      getDb().run(
        "UPDATE variable_sources SET lastRunAt = ?, lastStatus = ?, lastError = ?, lastKeysJson = '[]', updatedAt = updatedAt WHERE id = ?",
        [now, "error", msg, source.id],
        () => resolve()
      );
    });
    return { ok: false, error: msg };
  }
}

function stopVariableSourcePoller(sourceId) {
  const cur = variableSourcePollers.get(sourceId);
  if (cur) clearInterval(cur);
  variableSourcePollers.delete(sourceId);
}

function ensureVariableSourcePoller(sourceRow) {
  const source = mapVariableSourceRow(sourceRow);
  if (!source) return;
  stopVariableSourcePoller(source.id);
  if (!source.enabled) return;
  if ((source.type === "json_poll" || source.type === "xml_poll") && !source.url) return;
  if (!["json_poll", "xml_poll", "clock_local"].includes(source.type)) return;

  const intervalMs = source.type === "clock_local"
    ? 1000
    : Math.max(10, Math.min(24 * 60 * 60, Number(source.intervalSec || 300))) * 1000;
  runVariableSource(source).catch(() => {});
  const timer = setInterval(() => {
    runVariableSource(source).catch(() => {});
  }, intervalMs);
  variableSourcePollers.set(source.id, timer);
}

function loadVariableSourcePollers() {
  getDb().all("SELECT * FROM variable_sources", [], (err, rows) => {
    if (err || !rows) return;
    rows.forEach((row) => ensureVariableSourcePoller(row));
  });
}

const ledPlaybackJobs = new Map(); // jobId -> { jobId, displayId, signId, effect, advanceAfterScroll, createdAt }
const ledPlaybackByDisplay = new Map(); // displayId -> current job snapshot

function getLedCallbackUrl() {
  return PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}/api/led/events` : "";
}

function clearLedPlaybackForDisplay(displayId) {
  const current = ledPlaybackByDisplay.get(displayId);
  if (current?.jobId) ledPlaybackJobs.delete(current.jobId);
  ledPlaybackByDisplay.delete(displayId);
}

function registerLedPlaybackJob(job) {
  if (!job?.displayId || !job?.jobId) return;
  clearLedPlaybackForDisplay(job.displayId);
  ledPlaybackByDisplay.set(job.displayId, job);
  ledPlaybackJobs.set(job.jobId, job);
}

async function pushToLedIfConfigured(displayId, sign) {
  if (!sign) return;

  getDb().get(
    "SELECT type, endpoint, configJson FROM displays WHERE id = ?",
    [displayId],
    async (err, d) => {
      if (err || !d) return;
      if ((d.type || "browser") !== "led") return;

      const endpoint = (d.endpoint || "").trim();
      if (!endpoint) return;

      const displayDefaults = safeParseJson(d.configJson, {});

      const useFallback = !sign.id;

      const buildAndSend = async (signRow) => {
        const perSign = safeParseJson(signRow.ledConfigJson, {});
        const merged = { ...displayDefaults, ...perSign };
        const variables = await getRuntimeVariablesMap();

        // Determine effect
        const effect = String(merged.effect || displayDefaults.effect || "static").toLowerCase();

        // Default behavior
        let multiline = merged.multiline || "wrap";
        let maxLines = merged.maxLines ?? 2;

        // ✅ HARD RULE for classic LED scroll:
        // Only allow multiline scrolling if explicitly requested via multiline:"newline"
        if (effect === "scroll") {
          const perSignMultiline = String(perSign.multiline || "").toLowerCase();
          if (perSignMultiline === "newline") {
            multiline = "newline";
            maxLines = perSign.maxLines ?? (merged.maxLines ?? 2);
          } else {
            multiline = "truncate";
            maxLines = 1;
          }
        }

        const renderedMessage = renderRuntimeVariables(signRow.message, variables);
        const rawText = stripHtmlToText(renderedMessage);
        const normalizedText = normalizeLedText(rawText, multiline);
        const ledSegmentInfo = await buildLedSegments({
          plainText: rawText,
          normalizedText,
          merged,
          effect,
        });
        const text = ledSegmentInfo.text;
        const segments = ledSegmentInfo.segments;
        const hasGraphicSegments = !!ledSegmentInfo.hasGraphicSegments;
        const requestedContentMode = String(merged.contentMode || "text").toLowerCase();
        const contentMode = hasGraphicSegments
          ? (segments.length === 1 && segments[0]?.type === "icon" ? "icon" : "icon_text")
          : (["icon", "icon_text"].includes(requestedContentMode) ? requestedContentMode : "text");

        // ✅ Final enforcement for scroll: never send wrap/maxLines>1 unless newline scroll is requested
        let sendMultiline = multiline;
        let sendMaxLines = maxLines;
        if (effect === "scroll" && sendMultiline !== "newline") {
          sendMultiline = "truncate";
          sendMaxLines = 1;
        }

        const advanceAfterScroll = !!merged.advanceAfterScroll;
        const callbackUrl = getLedCallbackUrl();
        const useScrollCallback =
          !!signRow.id &&
          !!callbackUrl &&
          effect === "scroll" &&
          advanceAfterScroll;
        const jobId = useScrollCallback ? uuidv4() : null;

        const payload = {
          text,
          effect,
          color: merged.color || signRow.textColor || "#ffffff",
          bgColor: merged.bgColor || signRow.bgColor || "#000000",
          scrollMs: merged.scrollMs ?? 35,
          blinkMs: merged.blinkMs ?? 450,
          yOffset: merged.yOffset ?? 0,

          // pass-through fields
          fontSize: merged.fontSize || "md",
          fontWeight: merged.fontWeight || "normal",
          align: merged.align || "left",
          multiline: sendMultiline,
          maxLines: sendMaxLines,
          contentMode,
          assetId: String(merged.assetId || "").trim(),
          assetUrl: "",
          iconAlign: merged.iconAlign || "center",
          textPosition: contentMode === "icon_text" ? "right" : "",
          segments,
          jobId,
          callbackUrl: useScrollCallback ? callbackUrl : "",
        };

        // 🔎 TEMP DEBUG: confirm what we send for scroll
        console.log(`[LED] display=${displayId} effect=${payload.effect} multiline=${payload.multiline} maxLines=${payload.maxLines} text="${payload.text}"`);

        try {
          const base = endpoint.replace(/\/+$/, "");
          const r = await fetch(`${base}/api/display`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          if (!r.ok) {
            clearLedPlaybackForDisplay(displayId);
            const txt = await r.text().catch(() => "");
            console.warn("LED push failed:", r.status, txt);
          } else if (useScrollCallback && jobId) {
            registerLedPlaybackJob({
              jobId,
              displayId,
              signId: signRow.id,
              effect,
              advanceAfterScroll,
              createdAt: Date.now(),
            });
          } else {
            clearLedPlaybackForDisplay(displayId);
          }
        } catch (e) {
          clearLedPlaybackForDisplay(displayId);
          console.warn("LED push error:", e);
        }
      };

      if (useFallback) {
        return buildAndSend({
          message: sign.message,
          textColor: sign.textColor,
          bgColor: sign.bgColor,
          ledConfigJson: sign.ledConfigJson || "",
        });
      }

      getDb().get(
        "SELECT id, message, textColor, bgColor, ledConfigJson FROM display_signs WHERE id = ? AND displayId = ?",
        [sign.id, displayId],
        (e2, row) => {
          if (e2 || !row) {
            return buildAndSend({
              message: sign.message,
              textColor: sign.textColor,
              bgColor: sign.bgColor,
              ledConfigJson: sign.ledConfigJson || "",
            });
          }
          buildAndSend(row);
        }
      );
    }
  );
}


async function clearLedIfConfigured(displayId) {
  clearLedPlaybackForDisplay(displayId);
  getDb().get(
    "SELECT type, endpoint FROM displays WHERE id = ?",
    [displayId],
    async (err, d) => {
      if (err || !d) return;
      if ((d.type || "browser") !== "led") return;

      const endpoint = (d.endpoint || "").trim();
      if (!endpoint) return;

      try {
        const base = endpoint.replace(/\/+$/, "");
        const r = await fetch(`${base}/api/clear`, { method: "POST" });
        if (!r.ok) {
          const txt = await r.text().catch(() => "");
          console.warn("LED clear failed:", r.status, txt);
        }
      } catch (e) {
        console.warn("LED clear error:", e);
      }
    }
  );
}


/* ----------------- automation (playlist auto-advance) ----------------- */
const automationTimers = new Map(); // displayId -> { t: Timeout, dueAt: number, reason: string }

function getAutomationConfigFromDisplayRow(displayRow) {
  const cfg = safeParseJson(displayRow?.configJson || "", {});
  const mode = String(cfg.automationMode || "manual").toLowerCase() === "auto" ? "auto" : "manual";
  const defSecRaw = Number(cfg.defaultSignTimeSec ?? 20);
  const defaultSignTimeSec = Number.isFinite(defSecRaw) ? Math.max(1, Math.min(24 * 60 * 60, Math.floor(defSecRaw))) : 20;
  return { mode, defaultSignTimeSec };
}

function getAutomationTimerSnapshot(displayId) {
  const cur = automationTimers.get(displayId);
  if (!cur) return null;

  const dueAt = Number(cur.dueAt);
  const startedAt = Number(cur.startedAt);
  const durationMs = Number(cur.durationMs);
  const msRemaining = Number.isFinite(dueAt) ? Math.max(0, dueAt - Date.now()) : 0;
  return {
    startedAt: Number.isFinite(startedAt) ? startedAt : null,
    dueAt: Number.isFinite(dueAt) ? dueAt : null,
    durationMs: Number.isFinite(durationMs) ? Math.max(0, durationMs) : null,
    secondsRemaining: Math.ceil(msRemaining / 1000),
    reason: cur.reason || "timer",
  };
}

function getAutomationStatus(displayRow) {
  const { mode } = getAutomationConfigFromDisplayRow(displayRow || {});
  const timer = displayRow?.id ? getAutomationTimerSnapshot(displayRow.id) : null;
  return {
    mode,
    running: !!timer,
    startedAt: timer?.startedAt || null,
    dueAt: timer?.dueAt || null,
    durationMs: timer?.durationMs || null,
    secondsRemaining: timer ? timer.secondsRemaining : null,
    reason: timer?.reason || (mode === "auto" ? "idle" : "manual"),
    activeSignId: displayRow?.activeSignId || null,
  };
}

function estimateScrollRuntimeSec(text, scrollMs) {
  const ms = Number(scrollMs ?? 35);
  const stepMs = Number.isFinite(ms) ? Math.max(5, Math.min(500, ms)) : 35;

  // Rough but stable: 7x13 font ≈ 6px/char; add one panel width (64px) to fully clear.
  // If multiline-newline, use the longest line as width driver.
  const lines = String(text || "").split(/\n/);
  const longest = lines.reduce((m, s) => Math.max(m, (s || "").length), 0);
  const chars = Math.max(1, longest);
  const px = 64 + (chars * 6);

  const durMs = Math.min(10 * 60 * 1000, Math.max(1000, Math.floor(px * stepMs + 500)));
  return Math.ceil(durMs / 1000);
}

function clearAutomationTimer(displayId) {
  const cur = automationTimers.get(displayId);
  if (cur?.t) clearTimeout(cur.t);
  automationTimers.delete(displayId);
}

function markAutomationWaitingForLedCallback(displayId, reason) {
  clearAutomationTimer(displayId);
  automationTimers.set(displayId, {
    t: null,
    startedAt: Date.now(),
    durationMs: null,
    dueAt: null,
    reason: reason || "awaiting-led-complete",
  });
}

function scheduleAutomationAdvance(displayId, runtimeSec, reason) {
  clearAutomationTimer(displayId);
  const sec = Number.isFinite(Number(runtimeSec)) ? Math.max(1, Math.floor(runtimeSec)) : 20;
  const startedAt = Date.now();
  const durationMs = sec * 1000;
  const dueAt = startedAt + durationMs;
  const t = setTimeout(() => {
    automationTimers.delete(displayId);
    advanceToNextSign(displayId).catch((e) => console.warn("automation advance failed:", e));
  }, durationMs);
  automationTimers.set(displayId, { t, startedAt, durationMs, dueAt, reason: reason || "timer" });
}

function applyAutomationAfterPlay(displayId, displayRow, playedRow, reason) {
  const { mode, defaultSignTimeSec } = getAutomationConfigFromDisplayRow(displayRow || {});
  if (mode === "auto") {
    scheduleAutomationForCurrent(displayId, displayRow, playedRow, defaultSignTimeSec, reason);
  } else {
    clearAutomationTimer(displayId);
  }
  return getAutomationStatus(displayRow);
}

async function playSignInternal(displayId, signId) {
  return new Promise((resolve, reject) => {
    getDb().get(
      "SELECT * FROM display_signs WHERE id = ? AND displayId = ?",
      [signId, displayId],
      (err, row) => {
        if (err) return reject(err);
        if (!row) return reject(Object.assign(new Error("Sign not found"), { code: 404 }));

        getDb().run(
          "UPDATE displays SET activeSignId = ?, updatedAt = ? WHERE id = ?",
          [signId, Date.now(), displayId],
          function (err2) {
            if (err2) return reject(err2);

            emitDisplayPlayRendered(displayId, row).catch((e3) => console.warn("display_play emit failed:", e3));
            pushToLedIfConfigured(displayId, row);

            resolve(row);
          }
        );
      }
    );
  });
}

async function playSignWithAutomation(displayId, signId, reason) {
  const playedRow = await playSignInternal(displayId, signId);
  const displayRow = await new Promise((resolve, reject) => {
    getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (err, drow) => {
      if (err) return reject(err);
      if (!drow) return reject(Object.assign(new Error("display not found"), { code: 404 }));
      resolve(drow);
    });
  });

  const automation = applyAutomationAfterPlay(displayId, displayRow, playedRow, reason);
  return { playedRow, displayRow, automation };
}

async function stepDisplay(displayId, step, reason) {
  return new Promise((resolve, reject) => {
    getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], async (err, drow) => {
      if (err || !drow) return reject(err || new Error("display not found"));

      getDb().all(
        "SELECT * FROM display_signs WHERE displayId = ? ORDER BY orderIndex ASC, updatedAt DESC",
        [displayId],
        async (e2, rows) => {
          if (e2) return reject(e2);
          if (!rows || rows.length === 0) {
            clearAutomationTimer(displayId);
            return resolve({ skipped: true, reason: "empty", automation: getAutomationStatus(drow) });
          }

          const currentId = drow.activeSignId || null;
          const currentIndex = rows.findIndex((r) => r.id === currentId);
          const delta = step < 0 ? -1 : 1;
          const targetIndex =
            currentIndex < 0
              ? (delta < 0 ? rows.length - 1 : 0)
              : (currentIndex + delta + rows.length) % rows.length;
          const target = rows[targetIndex];

          try {
            const { playedRow, automation } = await playSignWithAutomation(displayId, target.id, reason);
            resolve({ success: true, playedRow, automation });
          } catch (e3) {
            reject(e3);
          }
        }
      );
    });
  });
}

async function advanceToNextSign(displayId) {
  return stepDisplay(displayId, 1, "auto-advance");
}

function scheduleAutomationForCurrent(displayId, displayRowMaybe, signRowMaybe, fallbackDefaultSec, reason) {
  // displayRowMaybe/signRowMaybe can be stale; re-derive config as best we can.
  const { mode, defaultSignTimeSec } = getAutomationConfigFromDisplayRow(displayRowMaybe || {});
  if (mode !== "auto") {
    clearAutomationTimer(displayId);
    return;
  }

  const perSignUse = (signRowMaybe?.useCustomRuntime || 0) ? 1 : 0;
  const perSignSec = signRowMaybe?.customRuntimeSec != null ? Number(signRowMaybe.customRuntimeSec) : null;
  let runtimeSec = perSignUse && Number.isFinite(perSignSec) ? perSignSec : (Number.isFinite(fallbackDefaultSec) ? fallbackDefaultSec : defaultSignTimeSec);

  // Optional LED scroll-complete gating (estimate-based unless a future player callback is added)
  try {
    const perLed = safeParseJson(signRowMaybe?.ledConfigJson || "", {});
    const merged = { ...(safeParseJson(displayRowMaybe?.configJson || "", {})), ...perLed };

    const advanceAfterScroll = !!merged.advanceAfterScroll;
    const effect = String(merged.effect || "static").toLowerCase();
    if (advanceAfterScroll && effect === "scroll") {
      if (
        (displayRowMaybe?.type || "browser") === "led" &&
        !!signRowMaybe?.id &&
        !!getLedCallbackUrl()
      ) {
        markAutomationWaitingForLedCallback(displayId, "awaiting-led-complete");
        return;
      }

      const text = normalizeLedText(stripHtmlToText(signRowMaybe?.message || ""), merged.multiline);
      const est = estimateScrollRuntimeSec(text, merged.scrollMs ?? 35);
      runtimeSec = Math.max(runtimeSec, est);
    }
  } catch {}

  runtimeSec = Math.max(1, Math.min(24 * 60 * 60, Math.floor(Number(runtimeSec) || 20)));
  scheduleAutomationAdvance(displayId, runtimeSec, reason || "schedule");
}

async function refreshAutomationForDisplay(displayId) {
  return new Promise((resolve) => {
    getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (err, drow) => {
      if (err || !drow) return resolve();

      const { mode, defaultSignTimeSec } = getAutomationConfigFromDisplayRow(drow);
      if (mode !== "auto") {
        clearAutomationTimer(displayId);
        return resolve();
      }

      // If no active sign, start at top; otherwise schedule based on current sign.
      const activeId = drow.activeSignId || null;
      if (!activeId) {
        stepDisplay(displayId, 1, "auto-start")
          .catch(() => {})
          .finally(resolve);
        return;
      }

      getDb().get("SELECT * FROM display_signs WHERE id = ? AND displayId = ?", [activeId, displayId], (e3, srow) => {
        if (e3 || !srow) {
          scheduleAutomationAdvance(displayId, defaultSignTimeSec, "auto-resume");
          return resolve();
        }
        scheduleAutomationForCurrent(displayId, drow, srow, defaultSignTimeSec, "auto-resume");
        resolve();
      });
    });
  });
}

/* ----------------- runtime variables ----------------- */

app.get("/api/variables", async (_req, res) => {
  const items = await getRuntimeVariableItems();
  const variables = await getRuntimeVariablesMap();
  res.json({ variables, items });
});

app.put("/api/variables/:key", (req, res) => {
  const key = sanitizeVariableKey(req.params.key);
  if (!key) {
    return res.status(400).json({ error: "invalid variable key" });
  }

  upsertRuntimeVariables(
    [{
      key,
      value: req.body?.value,
      label: req.body?.label,
      description: req.body?.description,
    }],
    (err, saved, changedKeys) => {
      if (err) return res.status(500).json({ error: "Database error" });
      if (changedKeys?.length) refreshActiveDisplays(changedKeys);
      res.json({ ok: true, item: saved[0] || null });
    }
  );
});

app.post("/api/variables", (req, res) => {
  let entries = [];

  if (Array.isArray(req.body?.items)) {
    entries = req.body.items;
  } else if (req.body?.variables && typeof req.body.variables === "object" && !Array.isArray(req.body.variables)) {
    entries = Object.entries(req.body.variables).map(([key, value]) => ({ key, value }));
  } else {
    return res.status(400).json({ error: "variables object or items array required" });
  }

  upsertRuntimeVariables(entries, (err, saved, changedKeys) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!saved.length) return res.status(400).json({ error: "no valid variables provided" });
    if (changedKeys?.length) refreshActiveDisplays(changedKeys);
    res.json({
      ok: true,
      updatedAt: saved[0]?.updatedAt || Date.now(),
      keys: saved.map((entry) => entry.key),
      items: saved,
    });
  });
});

app.post("/api/variables/webhook", (req, res) => {
  const vars = req.body?.variables;
  if (!vars || typeof vars !== "object" || Array.isArray(vars)) {
    return res.status(400).json({ error: "variables object required" });
  }

  const entries = Object.entries(vars).map(([key, value]) => ({ key, value }));
  upsertRuntimeVariables(entries, (err, saved, changedKeys) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!saved.length) return res.status(400).json({ error: "no valid variables provided" });
    if (changedKeys?.length) refreshActiveDisplays(changedKeys);
    res.json({
      ok: true,
      source: "webhook",
      updatedAt: saved[0]?.updatedAt || Date.now(),
      keys: saved.map((entry) => entry.key),
    });
  });
});

app.delete("/api/variables/:key", (req, res) => {
  const key = sanitizeVariableKey(req.params.key);
  if (!key) {
    return res.status(400).json({ error: "invalid variable key" });
  }

  getDb().run("DELETE FROM runtime_variables WHERE key = ?", [key], function (err) {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!this.changes) return res.status(404).json({ error: "Variable not found" });
    refreshActiveDisplays([key]);
    res.json({ ok: true, key });
  });
});

/* ----------------- variable sources ----------------- */

app.get("/api/variable-sources", (_req, res) => {
  getDb().all("SELECT * FROM variable_sources ORDER BY createdAt ASC, name ASC", [], (err, rows) => {
    if (err) return res.status(500).json({ error: "Database error" });
    res.json({ sources: (rows || []).map(mapVariableSourceRow).filter(Boolean), countdowns: countdowns.listConfigured() });
  });
});

// Definition files describe the existing JSON poller; preview never starts a poller.
app.post("/api/source-definitions/preview", async (req, res) => {
  const def = req.body;
  const allowed = (object, fields) => object && typeof object === "object" &&
    !Array.isArray(object) && Object.keys(object).every(key => fields.includes(key));
  if (!allowed(def, ["schemaVersion", "type", "name", "url", "intervalSec", "mappings"]) ||
      def.schemaVersion !== 1 || def.type !== "json_poll" ||
      typeof def.name !== "string" || !def.name.trim() ||
      !Number.isInteger(def.intervalSec) || def.intervalSec < 10 || def.intervalSec > 86400 ||
      !Array.isArray(def.mappings) || !def.mappings.length) {
    return res.status(400).json({ error: "Expected a version 1 JSON polling definition. Check the template and polling interval (10–86400 seconds)." });
  }
  let url;
  try { url = new URL(def.url); } catch {}
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    return res.status(400).json({ error: "Enter an HTTP or HTTPS feed URL without embedded credentials." });
  }
  const keys = new Set();
  for (const m of def.mappings) {
    if (!allowed(m, ["key", "path", "prefix", "suffix", "decimals"]) ||
        typeof m.key !== "string" || !m.key || sanitizeVariableKey(m.key) !== m.key || keys.has(m.key) ||
        typeof m.path !== "string" || !m.path.trim() ||
        [m.prefix, m.suffix].some(v => v !== undefined && typeof v !== "string") ||
        (m.decimals !== undefined && (!Number.isInteger(m.decimals) || m.decimals < 0 || m.decimals > 6))) {
      return res.status(400).json({ error: "Each mapping needs a unique variable key, a field path and valid formatting." });
    }
    keys.add(m.key);
  }
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Feed returned HTTP " + response.status);
    const data = await response.json();
    const values = def.mappings.map(m => {
      const raw = getJsonPathValue(data, m.path);
      if (raw == null || !["string", "number", "boolean"].includes(typeof raw)) throw new Error("Expected a text, numeric or boolean value at " + m.path);
      return { key: m.key, value: formatMappedValue(raw, m) };
    });
    res.json({ values });
  } catch (err) {
    res.status(422).json({ error: "Preview failed: " + err.message });
  }
});

app.post("/api/variable-sources", (req, res) => {
  const name = String(req.body?.name || "Untitled Source").trim();
  const type = String(req.body?.type || "json_poll").trim();
  const url = String(req.body?.url || "").trim();
  const method = String(req.body?.method || "GET").toUpperCase();
  const enabled = req.body?.enabled === false ? 0 : 1;
  const intervalFloor = type === "clock_local" ? 1 : 10;
  const requestedIntervalSec = Math.max(intervalFloor, Math.min(24 * 60 * 60, Number(req.body?.intervalSec || (type === "clock_local" ? 1 : 300))));
  const intervalSec = type === "clock_local" ? 1 : requestedIntervalSec;
  const headersJson = JSON.stringify(req.body?.headers && typeof req.body.headers === "object" ? req.body.headers : {});
  const body = type === "clock_local"
    ? JSON.stringify({
        timezone: String(req.body?.timezone || safeParseJson(req.body?.body || "{}", {}).timezone || "UTC").trim() || "UTC",
        format: String(req.body?.format || safeParseJson(req.body?.body || "{}", {}).format || "HH:mm:ss").trim() || "HH:mm:ss",
        variableKey: sanitizeVariableKey(req.body?.variableKey || safeParseJson(req.body?.body || "{}", {}).variableKey || "clock_now"),
        label: req.body?.label == null ? "" : String(req.body.label),
        description: req.body?.description == null ? "" : String(req.body.description),
      })
    : (req.body?.body == null ? "" : String(req.body.body));
  const mappingsJson = JSON.stringify(Array.isArray(req.body?.mappings) ? req.body.mappings : []);
  if (!["json_poll", "xml_poll", "clock_local"].includes(type)) return res.status(400).json({ error: "unsupported source type" });
  if ((type === "json_poll" || type === "xml_poll") && !url) return res.status(400).json({ error: "url required" });
  if (type === "clock_local") {
    const cfg = safeParseJson(body, {});
    if (!sanitizeVariableKey(cfg.variableKey)) return res.status(400).json({ error: "variable key required" });
    try { formatClockValue(cfg); } catch { return res.status(400).json({ error: "invalid timezone" }); }
  }

  const id = uuidv4();
  const now = Date.now();
  getDb().run(
    `
      INSERT INTO variable_sources
        (id, name, type, enabled, url, method, headersJson, body, intervalSec, mappingsJson, createdAt, updatedAt, lastStatus, lastError, lastKeysJson)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '[]')
    `,
    [id, name, type, enabled, url, method, headersJson, body, intervalSec, mappingsJson, now, now],
    function (err) {
      if (err) return res.status(500).json({ error: "Database error" });
      const source = {
        id, name, type, enabled: !!enabled, url, method, headersJson, body, intervalSec, mappingsJson,
        createdAt: now, updatedAt: now, lastRunAt: null, lastStatus: "", lastError: "",
      };
      ensureVariableSourcePoller(source);
      res.json({ ok: true, source: mapVariableSourceRow(source) });
    }
  );
});

app.put("/api/variable-sources/:id", (req, res) => {
  const { id } = req.params;
  getDb().get("SELECT * FROM variable_sources WHERE id = ?", [id], (err, row) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!row) return res.status(404).json({ error: "Source not found" });

    const source = mapVariableSourceRow(row);
    const next = {
      ...source,
      name: req.body?.name != null ? String(req.body.name).trim() : source.name,
      type: req.body?.type != null ? String(req.body.type).trim() : source.type,
      enabled: req.body?.enabled == null ? source.enabled : !!req.body.enabled,
      url: req.body?.url != null ? String(req.body.url).trim() : source.url,
      method: req.body?.method != null ? String(req.body.method).toUpperCase() : source.method,
      headersJson: req.body?.headers && typeof req.body.headers === "object" ? JSON.stringify(req.body.headers) : source.headersJson,
      body: req.body?.body != null ? String(req.body.body) : source.body,
      intervalSec: req.body?.intervalSec == null
        ? source.intervalSec
        : Math.max(
            (req.body?.type || source.type) === "clock_local" ? 1 : 10,
            Math.min(24 * 60 * 60, Number(req.body.intervalSec || ((req.body?.type || source.type) === "clock_local" ? 1 : 300)))
          ),
      mappingsJson: Array.isArray(req.body?.mappings) ? JSON.stringify(req.body.mappings) : source.mappingsJson,
      updatedAt: Date.now(),
    };
    if (next.type === "clock_local") {
      const existingConfig = safeParseJson(source.body || "", {});
      const nextConfig = {
        timezone: String(req.body?.timezone ?? existingConfig.timezone ?? "UTC").trim() || "UTC",
        format: String(req.body?.format ?? existingConfig.format ?? "HH:mm:ss").trim() || "HH:mm:ss",
        variableKey: sanitizeVariableKey(req.body?.variableKey ?? existingConfig.variableKey ?? "clock_now"),
        label: req.body?.label ?? existingConfig.label ?? "",
        description: req.body?.description ?? existingConfig.description ?? "",
      };
      if (!nextConfig.variableKey) return res.status(400).json({ error: "variable key required" });
      try { formatClockValue(nextConfig); } catch { return res.status(400).json({ error: "invalid timezone" }); }
      next.body = JSON.stringify(nextConfig);
      next.url = "";
      next.method = "GET";
      next.headersJson = "";
      next.mappingsJson = "[]";
      next.intervalSec = 1;
    }

    if (!["json_poll", "xml_poll", "clock_local"].includes(next.type)) return res.status(400).json({ error: "unsupported source type" });
    if ((next.type === "json_poll" || next.type === "xml_poll") && !next.url) return res.status(400).json({ error: "url required" });

    getDb().run(
      `
        UPDATE variable_sources
        SET name = ?, type = ?, enabled = ?, url = ?, method = ?, headersJson = ?, body = ?, intervalSec = ?, mappingsJson = ?, updatedAt = ?
        WHERE id = ?
      `,
      [next.name, next.type, next.enabled ? 1 : 0, next.url, next.method, next.headersJson, next.body, next.intervalSec, next.mappingsJson, next.updatedAt, id],
      function (err2) {
        if (err2) return res.status(500).json({ error: "Database error" });
        ensureVariableSourcePoller(next);
        res.json({ ok: true, source: mapVariableSourceRow(next) });
      }
    );
  });
});

app.post("/api/variable-sources/:id/run", (req, res) => {
  const { id } = req.params;
  getDb().get("SELECT * FROM variable_sources WHERE id = ?", [id], async (err, row) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!row) return res.status(404).json({ error: "Source not found" });
    const result = await runVariableSource(row);
    res.json(result);
  });
});

app.delete("/api/variable-sources/:id", (req, res) => {
  const { id } = req.params;
  stopVariableSourcePoller(id);
  getDb().run("DELETE FROM variable_sources WHERE id = ?", [id], function (err) {
    if (err) return res.status(500).json({ error: "Database error" });
    res.json({ ok: true });
  });
});

/* ----------------- LED assets ----------------- */

app.get("/api/led-assets", (_req, res) => {
  getDb().all("SELECT * FROM led_assets ORDER BY createdAt DESC, name ASC", [], (err, rows) => {
    if (err) return res.status(500).json({ error: "Database error" });
    res.json({
      assets: (rows || []).map((row) => ({
        id: row.id,
        name: row.name,
        width: Number(row.width || 0),
        height: Number(row.height || 0),
        createdAt: row.createdAt != null ? Number(row.createdAt) : null,
        updatedAt: row.updatedAt != null ? Number(row.updatedAt) : null,
        url: `/uploads/led-assets/${row.filename}`,
        publicUrl: PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}/uploads/led-assets/${row.filename}` : "",
      })),
    });
  });
});

app.post("/api/led-assets", ledAssetUpload.single("file"), (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: "PNG file required" });
  try {
    const size = getPngSize(file.path);
    const id = uuidv4();
    const now = Date.now();
    const name = String(req.body?.name || path.basename(file.originalname || file.filename, path.extname(file.originalname || file.filename))).trim() || "Untitled Asset";
    getDb().run(
      "INSERT INTO led_assets (id, name, filename, mimeType, width, height, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [id, name, file.filename, "image/png", size.width, size.height, now, now],
      (err) => {
        if (err) {
          try { fs.unlinkSync(file.path); } catch {}
          return res.status(500).json({ error: "Database error" });
        }
        res.json({
          ok: true,
          asset: {
            id,
            name,
            width: size.width,
            height: size.height,
            createdAt: now,
            updatedAt: now,
            url: `/uploads/led-assets/${file.filename}`,
            publicUrl: PUBLIC_BASE_URL ? `${PUBLIC_BASE_URL}/uploads/led-assets/${file.filename}` : "",
          },
        });
      }
    );
  } catch (e) {
    try { fs.unlinkSync(file.path); } catch {}
    res.status(400).json({ error: String(e.message || e) });
  }
});

app.put("/api/led-assets/:id", (req, res) => {
  const { id } = req.params;
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "name required" });
  const now = Date.now();
  getDb().run("UPDATE led_assets SET name = ?, updatedAt = ? WHERE id = ?", [name, now, id], function (err) {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!this.changes) return res.status(404).json({ error: "Asset not found" });
    res.json({ ok: true, id, name, updatedAt: now });
  });
});

app.delete("/api/led-assets/:id", (req, res) => {
  const { id } = req.params;
  getDb().get("SELECT filename FROM led_assets WHERE id = ?", [id], (err, row) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!row) return res.status(404).json({ error: "Asset not found" });
    getDb().run("DELETE FROM led_assets WHERE id = ?", [id], function (err2) {
      if (err2) return res.status(500).json({ error: "Database error" });
      try { fs.unlinkSync(path.join(ledAssetDir, row.filename)); } catch {}
      res.json({ ok: true });
    });
  });
});

/* ----------------- displays CRUD ----------------- */

app.get("/api/displays", (_req, res) => {
  getDb().all(
    "SELECT * FROM displays ORDER BY orderIndex ASC, updatedAt DESC",
    [],
    (err, rows) => {
      if (err) return res.status(500).json({ error: "Database error" });
      res.json(mapDisplays(rows));
    }
  );
});

app.post("/api/displays", (req, res) => {
  const name = (req.body.name || "Untitled Display").trim();
  const id = uuidv4();
  const now = Date.now();

  getDb().get("SELECT MAX(orderIndex) AS maxOrd FROM displays", [], (e2, r2) => {
    const nextOrd = r2 && r2.maxOrd != null ? r2.maxOrd + 1 : 0;
    getDb().run(
      `INSERT INTO displays (id, name, activeSignId, updatedAt, orderIndex) VALUES (?, ?, NULL, ?, ?)`,
      [id, name, now, nextOrd],
      function (err) {
        if (err) return res.status(500).json({ error: "Database error" });
        emitDisplaysList();
        res.json({ id, name, activeSignId: null, updatedAt: now, orderIndex: nextOrd });
      }
    );
  });
});

app.put("/api/displays/:displayId", (req, res) => {
  const { displayId } = req.params;
  const name = (req.body.name || "").trim();
  if (!name) return res.status(400).json({ error: "Name required" });
  getDb().run(
    "UPDATE displays SET name = ?, updatedAt = ? WHERE id = ?",
    [name, Date.now(), displayId],
    function (err) {
      if (err) return res.status(500).json({ error: "Database error" });
      emitDisplaysList();
      res.json({ success: true });
    }
  );
});

app.delete("/api/displays/:displayId", (req, res) => {
  const { displayId } = req.params;
  getDb().run("DELETE FROM displays WHERE id = ?", [displayId], function (err) {
    if (err) return res.status(500).json({ error: "Database error" });
    emitDisplaysList();
    res.json({ success: true });
  });
});

app.get("/api/displays/:displayId", (req, res) => {
  const { displayId } = req.params;
  getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!drow) return res.status(404).json({ error: "Display not found" });
    getPlaylist(displayId, (err2, playlist) => {
      if (err2) return res.status(500).json({ error: "Database error" });
      res.json({
        id: drow.id,
        name: drow.name,
        activeSignId: drow.activeSignId || null,
        updatedAt: drow.updatedAt,
        orderIndex: drow.orderIndex ?? 0,

        // LED config
        type: drow.type || "browser",
        endpoint: drow.endpoint || "",
        configJson: drow.configJson || "",
        automation: getAutomationStatus(drow),

        playlist,
      });
    });
  });
});

app.post("/api/led/events", async (req, res) => {
  const event = String(req.body?.event || "").trim();
  const jobId = String(req.body?.jobId || "").trim();

  if (!event) return res.status(400).json({ error: "event required" });
  if (!jobId) return res.status(400).json({ error: "jobId required" });

  const job = ledPlaybackJobs.get(jobId);
  if (!job) {
    return res.json({ ok: true, ignored: true, reason: "unknown-job" });
  }

  const current = ledPlaybackByDisplay.get(job.displayId);
  if (!current || current.jobId !== jobId) {
    ledPlaybackJobs.delete(jobId);
    return res.json({ ok: true, ignored: true, reason: "stale-job" });
  }

  if (event !== "scroll-cycle-complete") {
    return res.json({ ok: true, ignored: true, reason: "unsupported-event" });
  }

  try {
    const drow = await new Promise((resolve, reject) => {
      getDb().get("SELECT * FROM displays WHERE id = ?", [job.displayId], (err, row) => {
        if (err) return reject(err);
        resolve(row || null);
      });
    });
    if (!drow) {
      clearLedPlaybackForDisplay(job.displayId);
      clearAutomationTimer(job.displayId);
      return res.json({ ok: true, ignored: true, reason: "display-missing" });
    }

    const { mode } = getAutomationConfigFromDisplayRow(drow);
    if (mode !== "auto" || drow.activeSignId !== job.signId || !job.advanceAfterScroll) {
      clearLedPlaybackForDisplay(job.displayId);
      clearAutomationTimer(job.displayId);
      return res.json({ ok: true, ignored: true, reason: "not-active-auto-scroll" });
    }

    clearLedPlaybackForDisplay(job.displayId);
    clearAutomationTimer(job.displayId);
    const result = await advanceToNextSign(job.displayId);
    return res.json({ ok: true, advanced: true, result });
  } catch (e) {
    console.warn("LED callback handling failed:", e);
    return res.status(500).json({ ok: false, error: "callback handling failed" });
  }
});

// Update display type + LED endpoint + LED defaults (used by the editor UI)
app.put("/api/displays/:displayId/config", (req, res) => {
  const { displayId } = req.params;
  const type = (req.body?.type || "browser").trim();     // "browser" | "led"
  const endpoint = (req.body?.endpoint || "").trim();
  const config = req.body?.config || {};

  if (type !== "browser" && type !== "led") {
    return res.status(400).json({ error: "type must be 'browser' or 'led'" });
  }
  if (type === "led" && !endpoint) {
    return res.status(400).json({ error: "endpoint required when type is 'led'" });
  }

  getDb().run(
    "UPDATE displays SET type = ?, endpoint = ?, configJson = ?, updatedAt = ? WHERE id = ?",
    [
      type,
      type === "led" ? endpoint : "",
      JSON.stringify(config || {}),
      Date.now(),
      displayId,
    ],
    function (err) {
      if (err) return res.status(500).json({ error: "Database error" });
      if (type !== "led") clearLedPlaybackForDisplay(displayId);
      emitDisplaysList();
      refreshAutomationForDisplay(displayId).catch(() => {});
      res.json({ success: true });
    }
  );
});


// Enable/configure LED display
app.put("/api/displays/:displayId/led", (req, res) => {
  const { displayId } = req.params;
  const endpoint = (req.body.endpoint || "").trim();
  const config = req.body.config || {};

  if (!endpoint) return res.status(400).json({ error: "endpoint required" });

  getDb().run(
    "UPDATE displays SET type = ?, endpoint = ?, configJson = ?, updatedAt = ? WHERE id = ?",
    ["led", endpoint, JSON.stringify(config), Date.now(), displayId],
    function (err) {
      if (err) return res.status(500).json({ error: "Database error" });
      emitDisplaysList();
      res.json({ success: true });
    }
  );
});

// Clear display (browser) + clear LED (if LED display)
app.post("/api/displays/:displayId/clear", (req, res) => {
  const { displayId } = req.params;
  getDb().run(
    "UPDATE displays SET activeSignId = NULL, updatedAt = ? WHERE id = ?",
    [Date.now(), displayId],
    function (err) {
      if (err) return res.status(500).json({ error: "Database error" });
      clearAutomationTimer(displayId);
      io.emit("display_play", { displayId, sign: null });
      clearLedIfConfigured(displayId);
      res.json({ success: true });
    }
  );
});

// One-off LED test (does not change activeSignId)
app.post("/api/displays/:displayId/led/test", (req, res) => {
  const { displayId } = req.params;
  const text = (req.body?.text || "SIGNUP → LED TEST").toString();

  // minimal signRow shape for pushToLed
  pushToLedIfConfigured(displayId, {
    message: text,
    textColor: "#00C853",
    bgColor: "#000000",
    ledConfigJson: "",
  });

  res.json({ success: true });
});

// Active sign helper
app.get("/api/displays/:displayId/active", (req, res) => {
  const { displayId } = req.params;
  getDb().get("SELECT activeSignId FROM displays WHERE id = ?", [displayId], (e, d) => {
    if (e) return res.status(500).json({ error: "Database error" });
    if (!d || !d.activeSignId) return res.json({ sign: null });
    getDb().get("SELECT * FROM display_signs WHERE id = ?", [d.activeSignId], (e2, row) => {
      if (e2) return res.status(500).json({ error: "Database error" });
      if (!row) return res.json({ sign: null });
      getRuntimeVariablesMap()
        .then((variables) => res.json({ sign: buildRenderedSignPayload(row, variables) }))
        .catch(() => res.json({ sign: buildRenderedSignPayload(row, {}) }));
    });
  });
});

app.get("/api/displays/:displayId/automation", (req, res) => {
  const { displayId } = req.params;
  getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!drow) return res.status(404).json({ error: "Display not found" });
    res.json(getAutomationStatus(drow));
  });
});

/* ----------------- signs within a display ----------------- */

app.post("/api/displays/:displayId/signs", (req, res) => {
  const { displayId } = req.params;
  const signId = (req.body.signId || "").trim();
  const name = (req.body.name || signId || "Untitled Sign").trim();
  if (!signId) return res.status(400).json({ error: "signId required" });

  getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: "Database error" });
    if (!drow) return res.status(404).json({ error: "Display not found" });

    const id = uuidv4();
    const now = Date.now();

    getDb().get(
      "SELECT MAX(orderIndex) AS maxOrd FROM display_signs WHERE displayId = ?",
      [displayId],
      (err2, r2) => {
        if (err2) return res.status(500).json({ error: "Database error" });
        const nextOrd = r2 && r2.maxOrd != null ? r2.maxOrd + 1 : 0;
        getDb().run(
          `
          INSERT INTO display_signs
            (id, displayId, signId, name, message, textColor, bgColor, fontFamily, orderIndex, updatedAt, ledConfigJson)
          VALUES (?, ?, ?, ?, '', '#ffffff', '#000000', 'sans-serif', ?, ?, '')
        `,
          [id, displayId, signId, name, nextOrd, now],
          function (err3) {
            if (err3) {
              if (String(err3).includes("UNIQUE")) {
                return res.status(409).json({ error: "signId must be unique in this display" });
              }
              return res.status(500).json({ error: "Database error" });
            }
            getPlaylist(displayId, (err4, playlist) => {
              if (err4) return res.status(500).json({ error: "Database error" });
              io.emit("playlist_update", { displayId, playlist });
              refreshAutomationForDisplay(displayId).catch(() => {});
              res.json({ id, displayId, signId, name, orderIndex: nextOrd, updatedAt: now });
            });
          }
        );
      }
    );
  });
});

app.put("/api/displays/:displayId/signs/:id", (req, res) => {
  const { displayId, id } = req.params;
  const { message, textColor, bgColor, fontFamily, name, signId, ledConfig, useCustomRuntime, customRuntimeSec } = req.body;

  getDb().get(
    "SELECT * FROM display_signs WHERE id = ? AND displayId = ?",
    [id, displayId],
    (err, row) => {
      if (err) return res.status(500).json({ error: "Database error" });
      if (!row) return res.status(404).json({ error: "Sign not found" });

      const newName = (name || row.name).trim();
      const newKey = (signId || row.signId).trim();
      const updatedAt = Date.now();

      const ledConfigJson =
        ledConfig && typeof ledConfig === "object"
          ? JSON.stringify(ledConfig)
          : (typeof ledConfig === "string" ? ledConfig : (row.ledConfigJson || ""));

      getDb().run(
        `
        UPDATE display_signs
        SET name = ?, signId = ?, message = ?, textColor = ?, bgColor = ?, fontFamily = ?, updatedAt = ?, ledConfigJson = ?, useCustomRuntime = ?, customRuntimeSec = ?
        WHERE id = ? AND displayId = ?
      `,
        [
          newName,
          newKey,
          typeof message === "string" ? message : row.message,
          textColor || row.textColor,
          bgColor || row.bgColor,
          fontFamily || row.fontFamily,
          updatedAt,
          ledConfigJson,
          useCustomRuntime ? 1 : 0,
          (customRuntimeSec === null || customRuntimeSec === undefined || customRuntimeSec === "") ? null : Number(customRuntimeSec),
          id,
          displayId,
        ],
        function (err2) {
          if (err2) {
            if (String(err2).includes("UNIQUE")) {
              return res.status(409).json({ error: "signId must be unique in this display" });
            }
            return res.status(500).json({ error: "Database error" });
          }

          getPlaylist(displayId, (err3, playlist) => {
            if (!err3) io.emit("playlist_update", { displayId, playlist });
          });

          // If updated sign is currently active: live update + LED update
          getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (e3, drow) => {
            if (!e3 && drow && drow.activeSignId === id) {
              const liveRow = {
                ...row,
                id,
                signId: newKey,
                name: newName,
                message: typeof message === "string" ? message : row.message,
                textColor: textColor || row.textColor,
                bgColor: bgColor || row.bgColor,
                fontFamily: fontFamily || row.fontFamily,
                updatedAt,
                ledConfigJson,
                useCustomRuntime: useCustomRuntime ? 1 : 0,
                customRuntimeSec: (customRuntimeSec === null || customRuntimeSec === undefined || customRuntimeSec === "") ? null : Number(customRuntimeSec),
              };

              emitDisplayPlayRendered(displayId, liveRow).catch((e4) => console.warn("active update emit failed:", e4));

              pushToLedIfConfigured(displayId, liveRow);

              // If automation is enabled, reset timer after live update
              getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (ae, ad) => {
                if (ae || !ad) return;
                const { mode, defaultSignTimeSec } = getAutomationConfigFromDisplayRow(ad);
                if (mode === "auto") {
                  scheduleAutomationForCurrent(displayId, ad, liveRow, defaultSignTimeSec, "active-sign-updated");
                }
              });
            }
          });

          res.json({ success: true });
        }
      );
    }
  );
});

app.delete("/api/displays/:displayId/signs/:id", (req, res) => {
  const { displayId, id } = req.params;

  getDb().run("DELETE FROM display_signs WHERE id = ? AND displayId = ?", [id, displayId], function (err) {
    if (err) return res.status(500).json({ error: "Database error" });

    getPlaylist(displayId, (err2, playlist) => {
      if (!err2) io.emit("playlist_update", { displayId, playlist });
    });

    getDb().get("SELECT * FROM displays WHERE id = ?", [displayId], (e2, drow) => {
      if (!e2 && drow && drow.activeSignId === id) {
        getDb().run("UPDATE displays SET activeSignId = NULL WHERE id = ?", [displayId]);
        io.emit("display_play", { displayId, sign: null });
        clearLedIfConfigured(displayId);
        refreshAutomationForDisplay(displayId).catch(() => {});
      }
    });

    res.json({ success: true });
  });
});

// Reorder signs within a display
app.post("/api/displays/:displayId/reorder", (req, res) => {
  const { displayId } = req.params;
  const order = Array.isArray(req.body.order) ? req.body.order : null;
  if (!order) return res.status(400).json({ error: "order array required" });

  getDb().serialize(() => {
    const stmt = getDb().prepare("UPDATE display_signs SET orderIndex = ? WHERE id = ? AND displayId = ?");
    order.forEach((id, idx) => stmt.run([idx, id, displayId]));
    stmt.finalize((err) => {
      if (err) return res.status(500).json({ error: "Database error" });
      getPlaylist(displayId, (err2, playlist) => {
        if (!err2) io.emit("playlist_update", { displayId, playlist });
      });
      res.json({ success: true });
    });
  });
});

/* ----------------- dashboard card reorder ----------------- */
app.post("/api/displays/reorder", (req, res) => {
  const order = Array.isArray(req.body.order) ? req.body.order : null;
  if (!order) return res.status(400).json({ error: "order array required" });

  getDb().serialize(() => {
    const stmt = getDb().prepare("UPDATE displays SET orderIndex = ? WHERE id = ?");
    order.forEach((displayId, idx) => stmt.run([idx, displayId]));
    stmt.finalize((err) => {
      if (err) return res.status(500).json({ error: "Database error" });
      emitDisplaysList();
      res.json({ success: true });
    });
  });
});

/* ----------------- playback ----------------- */
app.post("/api/displays/:displayId/play/:id", async (req, res) => {
  const { displayId, id } = req.params;

  try {
    const { playedRow, automation } = await playSignWithAutomation(displayId, id, "manual-play");
    res.json({ success: true, signId: playedRow.id, automation });
  } catch (e) {
    const code = e?.code === 404 ? 404 : 500;
    res.status(code).json({ error: code === 404 ? "Sign not found" : "Database error" });
  }
});

app.post("/api/displays/:displayId/prev", async (req, res) => {
  const { displayId } = req.params;
  try {
    const result = await stepDisplay(displayId, -1, "manual-prev");
    if (result.skipped) {
      return res.json({ success: false, reason: result.reason, automation: result.automation });
    }
    res.json({ success: true, signId: result.playedRow.id, automation: result.automation });
  } catch (e) {
    res.status(500).json({ error: "Database error" });
  }
});

app.post("/api/displays/:displayId/next", async (req, res) => {
  const { displayId } = req.params;
  try {
    const result = await stepDisplay(displayId, 1, "manual-next");
    if (result.skipped) {
      return res.json({ success: false, reason: result.reason, automation: result.automation });
    }
    res.json({ success: true, signId: result.playedRow.id, automation: result.automation });
  } catch (e) {
    res.status(500).json({ error: "Database error" });
  }
});

/* ----------------- backup ----------------- */
app.get("/api/backup", (_req, res) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const src = DB_PATH;
  const dest = path.join(__dirname, `signup_backup_${timestamp}.db`);
  fs.copyFile(src, dest, (err) => {
    if (err) return res.status(500).json({ error: "Backup failed", details: String(err) });
    res.download(dest, (err2) => {
      if (err2) console.error("send backup error:", err2);
      fs.unlink(dest, () => {});
    });
  });
});

/* ----------------- restore (upload & replace DB) ----------------- */
app.post("/api/restore", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  const tmpPath = req.file.path;

  const probe = new sqlite3.Database(tmpPath, sqlite3.OPEN_READONLY, (err) => {
    if (err) {
      fs.unlink(tmpPath, () => {});
      return res.status(400).json({ error: "Invalid SQLite database file" });
    }
    probe.close(() => {
      reloadFromFile(tmpPath, (restoreErr) => {
        fs.unlink(tmpPath, () => {});
        if (restoreErr) {
          console.error("Restore failed:", restoreErr);
          return res.status(500).json({ error: "Restore failed" });
        }
        emitDisplaysList();
        return res.json({ success: true });
      });
    });
  });
});

/* ----------------- Remote Control (RC) mini-API ----------------- */
const RC_API_KEY = process.env.RC_API_KEY || "";
function rcAuth(req, res, next) {
  if (!RC_API_KEY) return next();
  const key = req.get("x-api-key") || req.query.key;
  if (key && key === RC_API_KEY) return next();
  return res.status(401).json({ error: "unauthorized" });
}
function findDisplayBySelector(sel, cb) {
  if (!sel) return cb(null, null);
  const looksLikeUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sel);
  const sql = looksLikeUuid ? "SELECT * FROM displays WHERE id = ?" : "SELECT * FROM displays WHERE name = ?";
  getDb().get(sql, [sel], (err, row) => cb(err, row || null));
}

app.get("/api/rc/v1/displays", rcAuth, (_req, res) => {
  getDb().all("SELECT id, name FROM displays ORDER BY orderIndex ASC, updatedAt DESC", [], (e, rows) => {
    if (e) return res.status(500).json({ error: "db" });
    res.json(rows);
  });
});

app.get("/api/rc/v1/signs", rcAuth, (req, res) => {
  const sel = (req.query.display || "").trim();
  if (!sel) return res.status(400).json({ error: "display required" });
  findDisplayBySelector(sel, (e, d) => {
    if (e) return res.status(500).json({ error: "db" });
    if (!d) return res.status(404).json({ error: "display not found" });
    getDb().all(
      "SELECT signId, name FROM display_signs WHERE displayId = ? ORDER BY orderIndex ASC, updatedAt DESC",
      [d.id],
      (err, rows) => {
        if (err) return res.status(500).json({ error: "db" });
        res.json(rows);
      }
    );
  });
});

app.post("/api/rc/v1/play", rcAuth, (req, res) => {
  const displaySel = (req.body.display || "").trim();
  const signKey = (req.body.sign || "").trim();
  if (!displaySel || !signKey) return res.status(400).json({ error: "display and sign required" });

  findDisplayBySelector(displaySel, (e, d) => {
    if (e) return res.status(500).json({ error: "db" });
    if (!d) return res.status(404).json({ error: "display not found" });

    getDb().get(
      "SELECT * FROM display_signs WHERE displayId = ? AND signId = ?",
      [d.id, signKey],
      (err, row) => {
        if (err) return res.status(500).json({ error: "db" });
        if (!row) return res.status(404).json({ error: "sign not found" });

        getDb().run(
          "UPDATE displays SET activeSignId = ?, updatedAt = ? WHERE id = ?",
          [row.id, Date.now(), d.id],
          function (e2) {
            if (e2) return res.status(500).json({ error: "db" });
            emitDisplayPlayRendered(d.id, row).catch((e3) => console.warn("remote play emit failed:", e3));
            pushToLedIfConfigured(d.id, row);
            res.json({
              ok: true,
              display: { id: d.id, name: d.name },
              active: { signId: row.signId, name: row.name },
            });
          }
        );
      }
    );
  });
});

app.get("/api/rc/v1/status", rcAuth, (req, res) => {
  const sel = (req.query.display || "").trim();
  if (!sel) return res.status(400).json({ error: "display required" });

  findDisplayBySelector(sel, (e, d) => {
    if (e) return res.status(500).json({ error: "db" });
    if (!d) return res.status(404).json({ error: "display not found" });

    if (!d.activeSignId) return res.json({ active: null });

    getDb().get("SELECT signId, name FROM display_signs WHERE id = ?", [d.activeSignId], (err, row) => {
      if (err) return res.status(500).json({ error: "db" });
      res.json({ active: row ? { signId: row.signId, name: row.name } : null });
    });
  });
});
/* --------------- end RC API --------------- */

/* ----------------- static + sockets ----------------- */
const buildPath = path.join(__dirname, "../frontend/build");
if (process.env.COUNTDOWN_SIMULATOR === "1") {
  app.get("/countdown-simulator", (_req, res) => res.sendFile(path.join(__dirname, "countdowns/controls.html")));
  app.post("/api/countdown-simulator/:action", (req, res) => {
    const ok = require("./countdowns/simulator").apply(req.params.action);
    res.status(ok ? 200 : 409).json({ ok });
  });
}
app.use("/uploads/led-assets", express.static(ledAssetDir));
app.use(express.static(buildPath));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api")) return next();
  res.sendFile(path.join(buildPath, "index.html"));
});

countdowns.connect(io);

io.on("connection", (socket) => {
  getDb().all("SELECT * FROM displays ORDER BY orderIndex ASC, updatedAt DESC", [], (err, rows) => {
    if (!err) socket.emit("displays_update", mapDisplays(rows));
  });
});

/* ----------------- start ----------------- */
const PORT = process.env.PORT || 2469;

ensureColumns().then(() => {
  loadVariableSourcePollers();
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
    console.log("DB path:", DB_PATH);
    console.log("Serving build from:", buildPath);

    // Bootstrap automation timers for any displays set to Auto
    getDb().all("SELECT id FROM displays", [], async (_e, rows) => {
      if (!rows) return;
      for (const r of rows) {
        try { await refreshAutomationForDisplay(r.id); } catch {}
      }
    });
  });
});
