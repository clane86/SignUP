// backend/db.js
const fs = require("fs");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const DB_PATH = path.join(process.env.SIGNUP_DATA_DIR || __dirname, "signup.db");

let currentDb = null;

function init(db) {
  db.serialize(() => {
    db.run("PRAGMA foreign_keys = ON");

    // --- Base schema ---
    // Displays table (now includes LED fields)
    db.run(`
      CREATE TABLE IF NOT EXISTS displays (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        activeSignId TEXT,
        updatedAt INTEGER,
        orderIndex INTEGER DEFAULT 0,
        type TEXT DEFAULT 'browser',
        endpoint TEXT DEFAULT '',
        configJson TEXT DEFAULT ''
      )
    `);

    // Signs within a display (playlist)
    db.run(`
      CREATE TABLE IF NOT EXISTS display_signs (
        id TEXT PRIMARY KEY,
        displayId TEXT NOT NULL,
        signId TEXT NOT NULL,
        name TEXT NOT NULL,
        message TEXT DEFAULT '',
        textColor TEXT DEFAULT '#fff',
        bgColor TEXT DEFAULT '#111',
        fontFamily TEXT DEFAULT 'sans-serif',
        orderIndex INTEGER DEFAULT 0,
        updatedAt INTEGER,
        ledConfigJson TEXT DEFAULT '',
        useCustomRuntime INTEGER DEFAULT 0,
        customRuntimeSec INTEGER,
        UNIQUE (displayId, signId),
        FOREIGN KEY(displayId) REFERENCES displays(id) ON DELETE CASCADE
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS runtime_variables (
        key TEXT PRIMARY KEY,
        label TEXT DEFAULT '',
        description TEXT DEFAULT '',
        value TEXT DEFAULT '',
        updatedAt INTEGER
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS variable_sources (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT DEFAULT 'json_poll',
        enabled INTEGER DEFAULT 1,
        url TEXT NOT NULL,
        method TEXT DEFAULT 'GET',
        headersJson TEXT DEFAULT '',
        body TEXT DEFAULT '',
        intervalSec INTEGER DEFAULT 300,
        mappingsJson TEXT DEFAULT '[]',
        createdAt INTEGER,
        updatedAt INTEGER,
        lastRunAt INTEGER,
        lastStatus TEXT DEFAULT '',
        lastError TEXT DEFAULT '',
        lastKeysJson TEXT DEFAULT '[]'
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS led_assets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        filename TEXT NOT NULL,
        mimeType TEXT DEFAULT 'image/png',
        width INTEGER DEFAULT 0,
        height INTEGER DEFAULT 0,
        createdAt INTEGER,
        updatedAt INTEGER
      )
    `);

    // --- Migrations ---
    db.all("PRAGMA table_info(displays)", (err, cols) => {
      if (err) {
        console.warn("PRAGMA table_info(displays) failed:", err);
        return;
      }

      const hasCol = (name) => Array.isArray(cols) && cols.some((c) => c.name === name);

      // orderIndex (older DBs might not have it)
      if (!hasCol("orderIndex")) {
        db.run("ALTER TABLE displays ADD COLUMN orderIndex INTEGER DEFAULT 0", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE displays add orderIndex failed:", e);
            return;
          }
          // Backfill a stable order based on updatedAt
          db.all("SELECT id FROM displays ORDER BY updatedAt ASC", (e2, rows) => {
            if (e2 || !rows) return;
            rows.forEach((r, idx) => {
              db.run("UPDATE displays SET orderIndex = ? WHERE id = ?", [idx, r.id]);
            });
          });
        });
      }

      // LED support columns
      if (!hasCol("type")) {
        db.run("ALTER TABLE displays ADD COLUMN type TEXT DEFAULT 'browser'", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE displays add type failed:", e);
          }
        });
      }
      if (!hasCol("endpoint")) {
        db.run("ALTER TABLE displays ADD COLUMN endpoint TEXT DEFAULT ''", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE displays add endpoint failed:", e);
          }
        });
      }
      if (!hasCol("configJson")) {
        db.run("ALTER TABLE displays ADD COLUMN configJson TEXT DEFAULT ''", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE displays add configJson failed:", e);
          }
        });
      }
    });

    db.all("PRAGMA table_info(display_signs)", (err, cols) => {
      if (err) {
        console.warn("PRAGMA table_info(display_signs) failed:", err);
        return;
      }
      const hasOrderIndex = Array.isArray(cols) && cols.some((c) => c.name === "orderIndex");
      if (!hasOrderIndex) {
        db.run("ALTER TABLE display_signs ADD COLUMN orderIndex INTEGER DEFAULT 0", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE display_signs add orderIndex failed:", e);
            return;
          }
          // Backfill per display
          db.all("SELECT id, displayId FROM display_signs ORDER BY updatedAt ASC", (e2, rows) => {
            if (e2 || !rows) return;
            const counters = new Map();
            rows.forEach((r) => {
              const idx = counters.get(r.displayId) ?? 0;
              counters.set(r.displayId, idx + 1);
              db.run(
                "UPDATE display_signs SET orderIndex = ? WHERE id = ?",
                [idx, r.id]
              );
            });
          });
        });
      }

      const hasLedConfigJson = Array.isArray(cols) && cols.some((c) => c.name === "ledConfigJson");
      if (!hasLedConfigJson) {
        db.run("ALTER TABLE display_signs ADD COLUMN ledConfigJson TEXT DEFAULT ''", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE display_signs add ledConfigJson failed:", e);
          }
        });
      }

      const hasUseCustomRuntime = Array.isArray(cols) && cols.some((c) => c.name === "useCustomRuntime");
      if (!hasUseCustomRuntime) {
        db.run("ALTER TABLE display_signs ADD COLUMN useCustomRuntime INTEGER DEFAULT 0", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE display_signs add useCustomRuntime failed:", e);
          }
        });
      }

      const hasCustomRuntimeSec = Array.isArray(cols) && cols.some((c) => c.name === "customRuntimeSec");
      if (!hasCustomRuntimeSec) {
        db.run("ALTER TABLE display_signs ADD COLUMN customRuntimeSec INTEGER", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE display_signs add customRuntimeSec failed:", e);
          }
        });
      }
    });

    db.all("PRAGMA table_info(runtime_variables)", (err, cols) => {
      if (err) {
        console.warn("PRAGMA table_info(runtime_variables) failed:", err);
        return;
      }
      const hasCol = (name) => Array.isArray(cols) && cols.some((c) => c.name === name);

      if (!hasCol("label")) {
        db.run("ALTER TABLE runtime_variables ADD COLUMN label TEXT DEFAULT ''", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE runtime_variables add label failed:", e);
          }
        });
      }
      if (!hasCol("description")) {
        db.run("ALTER TABLE runtime_variables ADD COLUMN description TEXT DEFAULT ''", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE runtime_variables add description failed:", e);
          }
        });
      }
    });

    db.all("PRAGMA table_info(variable_sources)", (err, cols) => {
      if (err) {
        console.warn("PRAGMA table_info(variable_sources) failed:", err);
        return;
      }
      const hasCol = (name) => Array.isArray(cols) && cols.some((c) => c.name === name);
      if (!hasCol("lastKeysJson")) {
        db.run("ALTER TABLE variable_sources ADD COLUMN lastKeysJson TEXT DEFAULT '[]'", (e) => {
          if (e && !String(e).includes("duplicate column name")) {
            console.warn("ALTER TABLE variable_sources add lastKeysJson failed:", e);
          }
        });
      }
    });
  });
}

function openDatabase() {
  const db = new sqlite3.Database(
    DB_PATH,
    sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE,
    (err) => {
      if (err) {
        console.error("Failed to open SQLite DB:", err);
      } else {
        init(db);
      }
    }
  );
  return db;
}

function getDb() {
  if (!currentDb) currentDb = openDatabase();
  return currentDb;
}

// Restore DB from uploaded file
function reloadFromFile(srcPath, cb) {
  try {
    if (currentDb) {
      currentDb.close(() => {});
      currentDb = null;
    }
  } catch (e) {
    // ignore
  }

  try {
    fs.copyFileSync(srcPath, DB_PATH);
  } catch (copyErr) {
    return cb(copyErr);
  }

  currentDb = openDatabase();
  setTimeout(() => cb(null), 50);
}

module.exports = { getDb, reloadFromFile, DB_PATH };
