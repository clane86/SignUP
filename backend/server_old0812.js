const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(cors());
app.use(express.json());

// In-memory store of signs
let signs = {};

// ---- API endpoints ----

// List all signs
app.get('/api/signs', (req, res) => {
  res.json(signs);
});

// Add a new sign
app.post('/api/signs', (req, res) => {
  const name = req.body.name || "Untitled Sign";
  const id = uuidv4();
  signs[id] = {
    name,
    message: '',
    updatedAt: new Date(),
    textColor: "#fff",
    bgColor: "#111",
    fontFamily: "sans-serif"
  };
  io.emit('signs_update', signs);
  res.json({ id, ...signs[id] });
});

// Rename a sign
app.put('/api/signs/:id', (req, res) => {
  const id = req.params.id;
  if (signs[id]) {
    signs[id].name = req.body.name || signs[id].name;
    io.emit('signs_update', signs);
    res.json(signs[id]);
  } else {
    res.status(404).json({ error: "Sign not found" });
  }
});

// Delete a sign
app.delete('/api/signs/:id', (req, res) => {
  const id = req.params.id;
  if (signs[id]) {
    delete signs[id];
    io.emit('signs_update', signs);
    res.json({ success: true });
  } else {
    res.status(404).json({ error: "Sign not found" });
  }
});

// Get specific sign
app.get('/api/sign/:id', (req, res) => {
  const id = req.params.id;
  if (signs[id]) {
    res.json(signs[id]);
  } else {
    res.status(404).json({ error: "Sign not found" });
  }
});

// Update specific sign's message & style
app.post('/api/sign/:id', (req, res) => {
  const id = req.params.id;
  if (signs[id]) {
    if (typeof req.body.message === "string") {
      signs[id].message = req.body.message;
    }
    if (req.body.textColor) signs[id].textColor = req.body.textColor;
    if (req.body.bgColor) signs[id].bgColor = req.body.bgColor;
    if (req.body.fontFamily) signs[id].fontFamily = req.body.fontFamily;
    signs[id].updatedAt = new Date();
    io.emit('sign_update', { id, ...signs[id] });
    res.json({ success: true });
  } else {
    res.status(404).json({ error: "Sign not found" });
  }
});

// Serve frontend
app.use(express.static(path.join(__dirname, '/frontend/build')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '/frontend/build/index.html'));
});

// Socket.IO
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.on('connection', (socket) => {
  socket.emit('signs_update', signs);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
