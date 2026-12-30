const simulator = require("./simulator");

async function readNexGen() {
  const started = performance.now();
  const response = await fetch(process.env.NEXGEN_FEED_URL, { signal: AbortSignal.timeout(2200) });
  if (!response.ok) throw new Error("Feed unavailable");
  const { mode, seconds, fraction, age, staleAfter } = await response.json();
  if (Number.isFinite(age) && age >= 0 && Number.isFinite(staleAfter) && staleAfter > 0 &&
      (mode === "idle" || (mode === "active" && Number.isFinite(seconds) && seconds >= 0 &&
        Number.isFinite(fraction) && fraction >= 0 && fraction <= 1))) {
    return { mode, seconds, fraction, age: age + (performance.now() - started) / 2000, staleAfter };
  }
  return { mode: mode === "stale" ? "stale" : "unavailable" };
}

const sources = new Map([["nexgen_break", readNexGen]]);
if (process.env.COUNTDOWN_SIMULATOR === "1") sources.set("sim_break", simulator.read);

function sourceFor(message) {
  for (const match of String(message || "").matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
    if (sources.has(match[1])) return match[1];
  }
  return null;
}

function connect(io) {
  const polling = new Set();
  async function poll(key) {
    const room = "countdown:" + key;
    polling.add(key);
    try {
      while (io.sockets.adapter.rooms.has(room)) {
        const started = performance.now();
        let sample;
        try { sample = await sources.get(key)(); }
        catch { sample = { mode: "unavailable" }; }
        io.to(room).emit("countdown_sample", { key, sample });
        await new Promise(resolve => setTimeout(resolve, Math.max(0, 500 - (performance.now() - started))));
      }
    } finally { polling.delete(key); }
  }
  io.on("connection", socket => {
    socket.on("watch_countdown", key => {
      if (!sources.has(key)) return;
      socket.join("countdown:" + key);
      if (!polling.has(key)) poll(key);
    });
    socket.on("leave_countdown", key => {
      if (sources.has(key)) socket.leave("countdown:" + key);
    });
  });
}
function listConfigured() {
  return [...sources.keys()]
    .filter(key => key !== "nexgen_break" || process.env.NEXGEN_FEED_URL)
    .map(key => ({ key, name: { nexgen_break: "NexGen Break Clock", sim_break: "Simulated Break Clock" }[key] || key }));
}

module.exports = { connect, sourceFor, listConfigured };
