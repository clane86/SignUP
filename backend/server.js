// backend/server.js
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const sqlite3 = require('sqlite3').verbose();

const { getDb, reloadFromFile, DB_PATH } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({ dest: uploadDir });

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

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
    };
  });
  return displays;
}

function emitDisplaysList() {
  getDb().all(
    'SELECT * FROM displays ORDER BY orderIndex ASC, updatedAt DESC',
    [],
    (err, rows) => {
      if (err) return console.error('Error fetching displays:', err);
      io.emit('displays_update', mapDisplays(rows));
    }
  );
}

function getPlaylist(displayId, cb) {
  getDb().all(
    'SELECT * FROM display_signs WHERE displayId = ? ORDER BY orderIndex ASC, updatedAt DESC',
    [displayId],
    (err, rows) => {
      if (err) return cb(err);
      const list = rows.map(r => ({
        id: r.id,
        displayId: r.displayId,
        signId: r.signId,
        name: r.name,
        message: r.message,
        textColor: r.textColor,
        bgColor: r.bgColor,
        fontFamily: r.fontFamily,
        orderIndex: r.orderIndex,
        updatedAt: r.updatedAt
      }));
      cb(null, list);
    }
  );
}

/* ----------------- displays CRUD ----------------- */

app.get('/api/displays', (_req, res) => {
  getDb().all(
    'SELECT * FROM displays ORDER BY orderIndex ASC, updatedAt DESC',
    [],
    (err, rows) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      res.json(mapDisplays(rows));
    }
  );
});

app.post('/api/displays', (req, res) => {
  const name = (req.body.name || 'Untitled Display').trim();
  const id = uuidv4();
  const now = Date.now();

  getDb().get('SELECT MAX(orderIndex) AS maxOrd FROM displays', [], (e2, r2) => {
    const nextOrd = (r2 && r2.maxOrd != null) ? (r2.maxOrd + 1) : 0;
    getDb().run(
      `INSERT INTO displays (id, name, activeSignId, updatedAt, orderIndex) VALUES (?, ?, NULL, ?, ?)`,
      [id, name, now, nextOrd],
      function (err) {
        if (err) return res.status(500).json({ error: 'Database error' });
        emitDisplaysList();
        res.json({ id, name, activeSignId: null, updatedAt: now, orderIndex: nextOrd });
      }
    );
  });
});

app.put('/api/displays/:displayId', (req, res) => {
  const { displayId } = req.params;
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Name required' });
  getDb().run(
    'UPDATE displays SET name = ?, updatedAt = ? WHERE id = ?',
    [name, Date.now(), displayId],
    function (err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      emitDisplaysList();
      res.json({ success: true });
    }
  );
});

app.delete('/api/displays/:displayId', (req, res) => {
  const { displayId } = req.params;
  getDb().run('DELETE FROM displays WHERE id = ?', [displayId], function (err) {
    if (err) return res.status(500).json({ error: 'Database error' });
    emitDisplaysList();
    res.json({ success: true });
  });
});

app.get('/api/displays/:displayId', (req, res) => {
  const { displayId } = req.params;
  getDb().get('SELECT * FROM displays WHERE id = ?', [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!drow) return res.status(404).json({ error: 'Display not found' });
    getPlaylist(displayId, (err2, playlist) => {
      if (err2) return res.status(500).json({ error: 'Database error' });
      res.json({
        id: drow.id,
        name: drow.name,
        activeSignId: drow.activeSignId || null,
        updatedAt: drow.updatedAt,
        orderIndex: drow.orderIndex ?? 0,
        playlist
      });
    });
  });
});

// Active sign helper for Editor/Display pages
app.get('/api/displays/:displayId/active', (req, res) => {
  const { displayId } = req.params;
  getDb().get('SELECT activeSignId FROM displays WHERE id = ?', [displayId], (e, d) => {
    if (e) return res.status(500).json({ error: 'Database error' });
    if (!d || !d.activeSignId) return res.json({ sign: null });
    getDb().get('SELECT * FROM display_signs WHERE id = ?', [d.activeSignId], (e2, row) => {
      if (e2) return res.status(500).json({ error: 'Database error' });
      res.json({ sign: row || null });
    });
  });
});

/* ----------------- signs within a display ----------------- */

app.post('/api/displays/:displayId/signs', (req, res) => {
  const { displayId } = req.params;
  const signId = (req.body.signId || '').trim();
  const name = (req.body.name || signId || 'Untitled Sign').trim();
  if (!signId) return res.status(400).json({ error: 'signId required' });

  getDb().get('SELECT * FROM displays WHERE id = ?', [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!drow) return res.status(404).json({ error: 'Display not found' });

    const id = uuidv4();
    const now = Date.now();

    getDb().get('SELECT MAX(orderIndex) AS maxOrd FROM display_signs WHERE displayId = ?', [displayId], (err2, r2) => {
      if (err2) return res.status(500).json({ error: 'Database error' });
      const nextOrd = (r2 && r2.maxOrd != null) ? (r2.maxOrd + 1) : 0;
      getDb().run(`
        INSERT INTO display_signs (id, displayId, signId, name, message, textColor, bgColor, fontFamily, orderIndex, updatedAt)
        VALUES (?, ?, ?, ?, '', '#fff', '#111', 'sans-serif', ?, ?)
      `, [id, displayId, signId, name, nextOrd, now], function (err3) {
        if (err3) {
          if (String(err3).includes('UNIQUE')) {
            return res.status(409).json({ error: 'signId must be unique in this display' });
          }
          return res.status(500).json({ error: 'Database error' });
        }
        getPlaylist(displayId, (err4, playlist) => {
          if (err4) return res.status(500).json({ error: 'Database error' });
          io.emit('playlist_update', { displayId, playlist });
          res.json({ id, displayId, signId, name, orderIndex: nextOrd, updatedAt: now });
        });
      });
    });
  });
});

app.get('/api/displays/:displayId/signs/:id', (req, res) => {
  const { displayId, id } = req.params;
  getDb().get('SELECT * FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Sign not found' });
    res.json(row);
  });
});

app.put('/api/displays/:displayId/signs/:id', (req, res) => {
  const { displayId, id } = req.params;
  const { message, textColor, bgColor, fontFamily, name, signId } = req.body;
  getDb().get('SELECT * FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Sign not found' });

    const newName = (name || row.name).trim();
    const newKey  = (signId || row.signId).trim();
    const updatedAt = Date.now();

    getDb().run(`
      UPDATE display_signs
      SET name = ?, signId = ?, message = ?, textColor = ?, bgColor = ?, fontFamily = ?, updatedAt = ?
      WHERE id = ? AND displayId = ?
    `, [
      newName, newKey,
      (typeof message === 'string' ? message : row.message),
      (textColor || row.textColor),
      (bgColor || row.bgColor),
      (fontFamily || row.fontFamily),
      updatedAt, id, displayId
    ], function (err2) {
      if (err2) {
        if (String(err2).includes('UNIQUE')) {
          return res.status(409).json({ error: 'signId must be unique in this display' });
        }
        return res.status(500).json({ error: 'Database error' });
      }
      getPlaylist(displayId, (err3, playlist) => {
        if (!err3) io.emit('playlist_update', { displayId, playlist });
      });
      // If the updated sign is currently active, push live update
      getDb().get('SELECT * FROM displays WHERE id = ?', [displayId], (e3, drow) => {
        if (!e3 && drow && drow.activeSignId === id) {
          io.emit('display_play', {
            displayId,
            sign: {
              id,
              signId: newKey,
              name: newName,
              message: (typeof message === 'string' ? message : row.message),
              textColor: (textColor || row.textColor),
              bgColor: (bgColor || row.bgColor),
              fontFamily: (fontFamily || row.fontFamily),
              updatedAt
            }
          });
        }
      });
      res.json({ success: true });
    });
  });
});

app.delete('/api/displays/:displayId/signs/:id', (req, res) => {
  const { displayId, id } = req.params;
  getDb().run('DELETE FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], function (err) {
    if (err) return res.status(500).json({ error: 'Database error' });
    getPlaylist(displayId, (err2, playlist) => {
      if (!err2) io.emit('playlist_update', { displayId, playlist });
    });
    getDb().get('SELECT * FROM displays WHERE id = ?', [displayId], (e2, drow) => {
      if (!e2 && drow && drow.activeSignId === id) {
        getDb().run('UPDATE displays SET activeSignId = NULL WHERE id = ?', [displayId]);
        io.emit('display_play', { displayId, sign: null });
      }
    });
    res.json({ success: true });
  });
});

// Reorder signs within a display (already existed)
app.post('/api/displays/:displayId/reorder', (req, res) => {
  const { displayId } = req.params;
  const order = Array.isArray(req.body.order) ? req.body.order : null;
  if (!order) return res.status(400).json({ error: 'order array required' });

  getDb().serialize(() => {
    const stmt = getDb().prepare('UPDATE display_signs SET orderIndex = ? WHERE id = ? AND displayId = ?');
    order.forEach((id, idx) => stmt.run([idx, id, displayId]));
    stmt.finalize((err) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      getPlaylist(displayId, (err2, playlist) => {
        if (!err2) io.emit('playlist_update', { displayId, playlist });
      });
      res.json({ success: true });
    });
  });
});

/* ----------------- NEW: dashboard card reorder ----------------- */
// Save global display card order
app.post('/api/displays/reorder', (req, res) => {
  const order = Array.isArray(req.body.order) ? req.body.order : null; // array of display ids
  if (!order) return res.status(400).json({ error: 'order array required' });

  getDb().serialize(() => {
    const stmt = getDb().prepare('UPDATE displays SET orderIndex = ? WHERE id = ?');
    order.forEach((displayId, idx) => stmt.run([idx, displayId]));
    stmt.finalize((err) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      emitDisplaysList(); // push to all dashboards
      res.json({ success: true });
    });
  });
});

/* ----------------- playback ----------------- */
app.post('/api/displays/:displayId/play/:id', (req, res) => {
  const { displayId, id } = req.params;
  getDb().get('SELECT * FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Sign not found' });

    getDb().run('UPDATE displays SET activeSignId = ?, updatedAt = ? WHERE id = ?', [id, Date.now(), displayId], function (err2) {
      if (err2) return res.status(500).json({ error: 'Database error' });
      const sign = {
        id: row.id,
        signId: row.signId,
        name: row.name,
        message: row.message,
        textColor: row.textColor,
        bgColor: row.bgColor,
        fontFamily: row.fontFamily,
        updatedAt: row.updatedAt
      };
      io.emit('display_play', { displayId, sign });
      res.json({ success: true });
    });
  });
});

/* ----------------- backup ----------------- */
app.get('/api/backup', (_req, res) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const src = DB_PATH;
  const dest = path.join(__dirname, `signup_backup_${timestamp}.db`);
  fs.copyFile(src, dest, (err) => {
    if (err) return res.status(500).json({ error: 'Backup failed', details: String(err) });
    res.download(dest, (err2) => {
      if (err2) console.error('send backup error:', err2);
      fs.unlink(dest, () => {});
    });
  });
});

/* ----------------- restore (upload & replace DB) ----------------- */
app.post('/api/restore', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const tmpPath = req.file.path;

  // Validate it's an openable SQLite database
  const probe = new sqlite3.Database(tmpPath, sqlite3.OPEN_READONLY, (err) => {
    if (err) {
      fs.unlink(tmpPath, () => {});
      return res.status(400).json({ error: 'Invalid SQLite database file' });
    }
    probe.close(() => {
      // Replace live DB
      reloadFromFile(tmpPath, (restoreErr) => {
        fs.unlink(tmpPath, () => {});
        if (restoreErr) {
          console.error('Restore failed:', restoreErr);
          return res.status(500).json({ error: 'Restore failed' });
        }
        // Broadcast updated displays list so clients refresh UI
        emitDisplaysList();
        return res.json({ success: true });
      });
    });
  });
});

/* ----------------- Remote Control (RC) mini-API ----------------- */
const RC_API_KEY = process.env.RC_API_KEY || ""; // set in compose to require a key
function rcAuth(req, res, next) {
  if (!RC_API_KEY) return next();
  const key = req.get("x-api-key") || req.query.key;
  if (key && key === RC_API_KEY) return next();
  return res.status(401).json({ error: "unauthorized" });
}
function findDisplayBySelector(sel, cb) {
  if (!sel) return cb(null, null);
  const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sel);
  const sql = looksLikeUuid ? "SELECT * FROM displays WHERE id = ?" : "SELECT * FROM displays WHERE name = ?";
  getDb().get(sql, [sel], (err, row) => cb(err, row || null));
}

app.get("/api/rc/v1/displays", rcAuth, (_req, res) => {
  getDb().all('SELECT id, name FROM displays ORDER BY orderIndex ASC, updatedAt DESC', [], (e, rows) => {
    if (e) return res.status(500).json({ error: 'db' });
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
  const signKey    = (req.body.sign || "").trim(); // Sign ID (not internal UUID)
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
            const sign = {
              id: row.id, signId: row.signId, name: row.name,
              message: row.message, textColor: row.textColor,
              bgColor: row.bgColor, fontFamily: row.fontFamily, updatedAt: row.updatedAt
            };
            io.emit("display_play", { displayId: d.id, sign });
            res.json({ ok: true, display: { id: d.id, name: d.name }, active: { signId: row.signId, name: row.name } });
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

    getDb().get(
      "SELECT signId, name FROM display_signs WHERE id = ?",
      [d.activeSignId],
      (err, row) => {
        if (err) return res.status(500).json({ error: "db" });
        res.json({ active: row ? { signId: row.signId, name: row.name } : null });
      }
    );
  });
});
/* --------------- end RC API --------------- */

/* ----------------- static + sockets ----------------- */
const buildPath = path.join(__dirname, '../frontend/build');
app.use(express.static(buildPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(buildPath, 'index.html'));
});

io.on('connection', (socket) => {
  getDb().all('SELECT * FROM displays ORDER BY orderIndex ASC, updatedAt DESC', [], (err, rows) => {
    if (!err) socket.emit('displays_update', mapDisplays(rows));
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log('DB path:', DB_PATH);
  console.log('Serving build from:', buildPath);
});
