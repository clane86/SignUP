const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

/* ----------------- helpers ----------------- */
function emitDisplaysList() {
  db.all('SELECT * FROM displays', [], (err, rows) => {
    if (err) return console.error('Error fetching displays:', err);
    const displays = {};
    rows.forEach((row) => {
      displays[row.id] = {
        id: row.id,
        name: row.name,
        activeSignId: row.activeSignId || null,
        updatedAt: row.updatedAt
      };
    });
    io.emit('displays_update', displays);
  });
}

function getPlaylist(displayId, cb) {
  db.all(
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

// list displays
app.get('/api/displays', (_req, res) => {
  db.all('SELECT * FROM displays', [], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    const displays = {};
    rows.forEach((row) => {
      displays[row.id] = {
        id: row.id, name: row.name, activeSignId: row.activeSignId || null, updatedAt: row.updatedAt
      };
    });
    res.json(displays);
  });
});

// create display
app.post('/api/displays', (req, res) => {
  const name = (req.body.name || 'Untitled Display').trim();
  const id = uuidv4();
  const now = Date.now();
  db.run(
    `INSERT INTO displays (id, name, activeSignId, updatedAt) VALUES (?, ?, NULL, ?)`,
    [id, name, now],
    function (err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      emitDisplaysList();
      res.json({ id, name, activeSignId: null, updatedAt: now });
    }
  );
});

// rename display
app.put('/api/displays/:displayId', (req, res) => {
  const { displayId } = req.params;
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Name required' });
  db.run(
    'UPDATE displays SET name = ?, updatedAt = ? WHERE id = ?',
    [name, Date.now(), displayId],
    function (err) {
      if (err) return res.status(500).json({ error: 'Database error' });
      emitDisplaysList();
      res.json({ success: true });
    }
  );
});

// delete display (and its signs)
app.delete('/api/displays/:displayId', (req, res) => {
  const { displayId } = req.params;
  db.run('DELETE FROM displays WHERE id = ?', [displayId], function (err) {
    if (err) return res.status(500).json({ error: 'Database error' });
    emitDisplaysList();
    res.json({ success: true });
  });
});

// get a display with playlist
app.get('/api/displays/:displayId', (req, res) => {
  const { displayId } = req.params;
  db.get('SELECT * FROM displays WHERE id = ?', [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!drow) return res.status(404).json({ error: 'Display not found' });
    getPlaylist(displayId, (err2, playlist) => {
      if (err2) return res.status(500).json({ error: 'Database error' });
      res.json({
        id: drow.id,
        name: drow.name,
        activeSignId: drow.activeSignId || null,
        updatedAt: drow.updatedAt,
        playlist
      });
    });
  });
});

/* ----------------- signs within a display ----------------- */

// create a sign in a display
app.post('/api/displays/:displayId/signs', (req, res) => {
  const { displayId } = req.params;
  const signId = (req.body.signId || '').trim(); // user-facing ID, required
  const name = (req.body.name || signId || 'Untitled Sign').trim();
  if (!signId) return res.status(400).json({ error: 'signId required' });

  db.get('SELECT * FROM displays WHERE id = ?', [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!drow) return res.status(404).json({ error: 'Display not found' });

    const id = uuidv4();
    const now = Date.now();

    // compute next orderIndex
    db.get('SELECT MAX(orderIndex) AS maxOrd FROM display_signs WHERE displayId = ?', [displayId], (err2, r2) => {
      if (err2) return res.status(500).json({ error: 'Database error' });
      const nextOrd = (r2 && r2.maxOrd != null) ? (r2.maxOrd + 1) : 0;
      db.run(`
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

// get one sign (by its internal id)
app.get('/api/displays/:displayId/signs/:id', (req, res) => {
  const { displayId, id } = req.params;
  db.get('SELECT * FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Sign not found' });
    res.json(row);
  });
});

// update a sign
app.put('/api/displays/:displayId/signs/:id', (req, res) => {
  const { displayId, id } = req.params;
  const { message, textColor, bgColor, fontFamily, name, signId } = req.body;
  db.get('SELECT * FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Sign not found' });

    const newName = (name || row.name).trim();
    const newKey = (signId || row.signId).trim();
    const updatedAt = Date.now();

    db.run(`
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
      // notify editor playlists
      getPlaylist(displayId, (err3, playlist) => {
        if (!err3) io.emit('playlist_update', { displayId, playlist });
      });
      // if this was active, push a live update
      db.get('SELECT * FROM displays WHERE id = ?', [displayId], (e3, drow) => {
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

// delete a sign
app.delete('/api/displays/:displayId/signs/:id', (req, res) => {
  const { displayId, id } = req.params;
  db.run('DELETE FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], function (err) {
    if (err) return res.status(500).json({ error: 'Database error' });
    getPlaylist(displayId, (err2, playlist) => {
      if (!err2) io.emit('playlist_update', { displayId, playlist });
    });
    // if it was active, clear active
    db.get('SELECT * FROM displays WHERE id = ?', [displayId], (e2, drow) => {
      if (!e2 && drow && drow.activeSignId === id) {
        db.run('UPDATE displays SET activeSignId = NULL WHERE id = ?', [displayId]);
        io.emit('display_play', { displayId, sign: null });
      }
    });
    res.json({ success: true });
  });
});

// reorder playlist
app.post('/api/displays/:displayId/reorder', (req, res) => {
  const { displayId } = req.params;
  const order = Array.isArray(req.body.order) ? req.body.order : null; // array of internal sign ids
  if (!order) return res.status(400).json({ error: 'order array required' });

  db.serialize(() => {
    const stmt = db.prepare('UPDATE display_signs SET orderIndex = ? WHERE id = ? AND displayId = ?');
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

// set active (play a sign)
app.post('/api/displays/:displayId/play/:id', (req, res) => {
  const { displayId, id } = req.params;
  db.get('SELECT * FROM display_signs WHERE id = ? AND displayId = ?', [id, displayId], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Sign not found' });

    db.run('UPDATE displays SET activeSignId = ?, updatedAt = ? WHERE id = ?', [id, Date.now(), displayId], function (err2) {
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

// get active sign for a display
app.get('/api/displays/:displayId/active', (req, res) => {
  const { displayId } = req.params;
  db.get('SELECT activeSignId FROM displays WHERE id = ?', [displayId], (err, drow) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!drow) return res.status(404).json({ error: 'Display not found' });
    if (!drow.activeSignId) return res.json({ sign: null });

    db.get('SELECT * FROM display_signs WHERE id = ?', [drow.activeSignId], (e2, row) => {
      if (e2) return res.status(500).json({ error: 'Database error' });
      if (!row) return res.json({ sign: null });
      res.json({
        sign: {
          id: row.id,
          signId: row.signId,
          name: row.name,
          message: row.message,
          textColor: row.textColor,
          bgColor: row.bgColor,
          fontFamily: row.fontFamily,
          updatedAt: row.updatedAt
        }
      });
    });
  });
});

/* ----------------- backup ----------------- */
app.get('/api/backup', (_req, res) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const src = path.join(__dirname, 'signup.db');
  const dest = path.join(__dirname, `signup_backup_${timestamp}.db`);
  fs.copyFile(src, dest, (err) => {
    if (err) return res.status(500).json({ error: 'Backup failed', details: String(err) });
    res.download(dest, (err2) => {
      if (err2) console.error('send backup error:', err2);
      fs.unlink(dest, () => {});
    });
  });
});

/* ----------------- static + sockets ----------------- */
const buildPath = path.join(__dirname, '../frontend/build');
app.use(express.static(buildPath));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(buildPath, 'index.html'));
});

io.on('connection', (socket) => {
  // initial display list
  db.all('SELECT * FROM displays', [], (err, rows) => {
    if (!err) {
      const displays = {};
      rows.forEach((row) => {
        displays[row.id] = { id: row.id, name: row.name, activeSignId: row.activeSignId || null, updatedAt: row.updatedAt };
      });
      socket.emit('displays_update', displays);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log('Serving build from:', buildPath);
});
