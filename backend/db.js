const sqlite3 = require('sqlite3').verbose();

const db = new sqlite3.Database(
  './signup.db',
  sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE,
  (err) => {
    if (err) {
      console.error('Failed to open SQLite DB:', err);
    } else {
      db.serialize(() => {
        db.run('PRAGMA foreign_keys = ON');

        // Displays (formerly “signs” at top level)
        db.run(`
          CREATE TABLE IF NOT EXISTS displays (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            activeSignId TEXT,
            updatedAt INTEGER
          )
        `);

        // Signs within a display (playlist)
        db.run(`
          CREATE TABLE IF NOT EXISTS display_signs (
            id TEXT PRIMARY KEY,
            displayId TEXT NOT NULL,
            signId TEXT NOT NULL,     -- user-facing ID (e.g., "Go")
            name TEXT NOT NULL,       -- human-friendly name (optional), can mirror signId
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
      });
    }
  }
);

module.exports = db;
