// backend/db.js
const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const DB_PATH = path.join(__dirname, 'signup.db');

function init(db) {
  db.serialize(() => {
    db.run('PRAGMA foreign_keys = ON');

    // Displays now include orderIndex (for dashboard card order).
    // If table already exists without that column, the migration below adds it.
    db.run(`
      CREATE TABLE IF NOT EXISTS displays (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        activeSignId TEXT,
        updatedAt INTEGER,
        orderIndex INTEGER DEFAULT 0
      )
    `);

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
        UNIQUE (displayId, signId),
        FOREIGN KEY(displayId) REFERENCES displays(id) ON DELETE CASCADE
      )
    `);

    // ---- lightweight migration: add displays.orderIndex if missing, then backfill ----
    db.all("PRAGMA table_info(displays)", (err, cols) => {
      if (err) {
        console.warn("PRAGMA table_info(displays) failed:", err);
        return;
      }
      const hasOrderIndex = Array.isArray(cols) && cols.some(c => c.name === 'orderIndex');
      if (!hasOrderIndex) {
        db.run("ALTER TABLE displays ADD COLUMN orderIndex INTEGER DEFAULT 0", (e) => {
          if (e && !String(e).includes('duplicate column name')) {
            console.warn("ALTER TABLE displays ADD COLUMN orderIndex failed:", e);
            return;
          }
          // Backfill deterministic order: by updatedAt ASC (oldest first)
          db.all("SELECT id FROM displays ORDER BY updatedAt ASC", (e2, rows) => {
            if (e2 || !rows) return;
            rows.forEach((r, idx) => {
              db.run("UPDATE displays SET orderIndex = ? WHERE id = ?", [idx, r.id]);
            });
          });
        });
      }
    });
    // ------------------------------------------------------------------------------
  });
}

function openDatabase() {
  const db = new sqlite3.Database(
    DB_PATH,
    sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE,
    (err) => {
      if (err) {
        console.error('Failed to open SQLite DB:', err);
      } else {
        init(db);
      }
    }
  );
  return db;
}

let currentDb = openDatabase();

function getDb() {
  return currentDb;
}

/**
 * Replace the on-disk DB with a new file and reopen the connection.
 * Caller should have validated the file before calling this.
 */
function reloadFromFile(srcPath, cb) {
  // Close current DB, copy new file into place, reopen
  currentDb.close((closeErr) => {
    if (closeErr) console.warn('Warning: error closing DB before restore:', closeErr);

    try {
      fs.copyFileSync(srcPath, DB_PATH);
    } catch (copyErr) {
      return cb(copyErr);
    }

    currentDb = openDatabase();
    // Give SQLite a tick to open before reporting success
    setTimeout(() => cb(null), 50);
  });
}

module.exports = { getDb, reloadFromFile, DB_PATH };
