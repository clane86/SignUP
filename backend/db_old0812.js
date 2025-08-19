// backend/db.js
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./signup.db', sqlite3.OPEN_READWRITE | sqlite3.OPEN_CREATE);

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS signs (
    id TEXT PRIMARY KEY,
    name TEXT,
    message TEXT,
    textColor TEXT,
    bgColor TEXT,
    fontFamily TEXT,
    updatedAt INTEGER
  )`);
});

module.exports = db;
