let start = 0;
let end = 0;
let dropoutUntil = 0;
function apply(action) {
  const now = performance.now();
  switch (action) {
    case "start": start = now; end = now + 90000; dropoutUntil = 0; break;
    case "idle": end = 0; dropoutUntil = 0; break;
    case "dropout":
      if (end <= now) return false;
      dropoutUntil = now + 8000;
      break;
    case "correct":
      if (end <= now) return false;
      end += 10000;
      dropoutUntil = 0;
      break;
    default: return false;
  }
  return true;
}
function read() {
  const now = performance.now();
  if (now < dropoutUntil) return { mode: "unavailable" };
  if (end <= now) return { mode: "idle", age: 0, staleAfter: 3 };
  return { mode: "active", seconds: (end - now) / 1000, fraction: (now - start) / (end - start), age: 0, staleAfter: 3 };
}
module.exports = { apply, read };
