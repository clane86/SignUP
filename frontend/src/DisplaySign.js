// frontend/src/DisplaySign.js
import React, { useEffect, useState, useRef } from "react";
import { useParams } from "react-router-dom";
import io from "socket.io-client";

const socket = io({
  path: "/socket.io",
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 500,
});

function BreakClock() {
  const latest = useRef(null);
  const [view, setView] = useState({ text: "Waiting…", fill: 0 });
  useEffect(() => {
    const receive = sample => {
      const received = performance.now();
      const previous = latest.current;
      const fresh = sample.age < sample.staleAfter;
      if (fresh && sample.mode === "idle") {
        latest.current = { ...sample, received };
      } else if (fresh && sample.mode === "active") {
        const end = received + (sample.seconds - sample.age) * 1000;
        if (previous?.mode !== "active" || Math.abs(end - previous.end) > 1000) {
          latest.current = { ...sample, received, end };
        }
      } else if (previous?.mode !== "active") {
        latest.current = { mode: fresh ? sample.mode : sample.mode === "unavailable" ? "unavailable" : "stale" };
      }
    };
    const watch = () => socket.emit("watch_nexgen_break");
    const disconnect = () => receive({ mode: "stale" });
    socket.on("nexgen_break_sample", receive);
    socket.on("connect", watch);
    socket.on("disconnect", disconnect);
    if (socket.connected) watch();
    const tick = setInterval(() => {
      const s = latest.current;
      if (!s) return;
      const age = s.age + (performance.now() - s.received) / 1000;
      let text = "Unavailable", fill = 0;
      if (s.mode === "stale" || (s.mode === "idle" && age >= s.staleAfter)) text = "Stale";
      else if (s.mode === "idle") text = "Idle";
      else if (s.mode === "active") {
        const ticks = Math.max(0, Math.ceil((s.seconds - age) * 10));
        const pad = n => String(n).padStart(2, "0");
        text = pad(Math.floor(ticks / 600)) + ":" + pad(Math.floor(ticks / 10) % 60) + "." + ticks % 10;
        fill = s.fraction + (1 - s.fraction) * (s.seconds ? Math.min(1, age / s.seconds) : 1);
      }
      setView({ text, fill });
    }, 100);
    return () => {
      clearInterval(tick);
      socket.off("connect", watch);
      socket.off("disconnect", disconnect);
      socket.off("nexgen_break_sample", receive);
      if (socket.connected) socket.emit("leave_nexgen_break");
    };
  }, []);
  return <div style={{ width: "100%", textAlign: "center", fontFamily: "inherit" }}>
    <div role="timer" style={{ fontFamily: "inherit", fontWeight: 700, fontSize: "10.4vw", lineHeight: 1.05 }}>{view.text}</div>
    <div style={{ height: "6vh", minHeight: 24, background: "#343d41", overflow: "hidden", marginTop: "1vh" }}>
      <div style={{ width: (view.fill * 100) + "%", height: "100%", background: "#ff5d52" }} />
    </div>
  </div>;
}

function lsBool(key, defTrue) {
  const v = localStorage.getItem(key);
  if (v === null) return !!defTrue;
  return v === "1";
}

async function requestAppFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
  if (req) {
    try { await req.call(el, { navigationUI: "hide" }); } catch {}
  }
}

export function DisplaySign() {
  const { id: displayId } = useParams();

  const [sign, setSign] = useState(null);
  const [isFull, setIsFull] = useState(false);

  // Cursor auto-hide after inactivity (configurable)
  const [cursorHideEnabled, setCursorHideEnabled] = useState(() => lsBool("su_cursor_hide_enabled", true));
  const [cursorSeconds, setCursorSeconds] = useState(() => {
    const v = parseInt(localStorage.getItem("su_cursor_hide_secs") || "3", 10);
    return isFinite(v) ? Math.max(1, Math.min(99, v)) : 3;
  });
  const [cursorVisible, setCursorVisible] = useState(true);
  const inactivityRef = useRef(null);

  const htmlToPlain = (html) => {
    if (!html) return "";
    let s = String(html);
    s = s.replace(/<(br|BR)\s*\/?>/g, "\n");
    s = s.replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, "\n");
    s = s.replace(/<li[^>]*>/gi, "• ");
    s = s.replace(/<[^>]+>/g, "");
    const tmp = document.createElement("div");
    tmp.innerHTML = s;
    s = tmp.textContent || tmp.innerText || "";
    s = s.replace(/\n{3,}/g, "\n\n");
    return s.trimEnd();
  };

  // Fetch current active sign + live updates
  useEffect(() => {
    let alive = true;
    let pollTimer = null;

    const fetchActive = () =>
      fetch(`/api/displays/${displayId}/active`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
        .then((data) => { if (alive) setSign(data.sign || null); })
        .catch((e) => console.error("fetch active failed:", e));

    const resetPoll = () => {
      if (pollTimer) window.clearInterval(pollTimer);
      const hidden = document.visibilityState === "hidden";
      pollTimer = window.setInterval(fetchActive, hidden ? 1500 : 1000);
    };

    socket.connect();

    fetchActive().then(() => {
      if (!alive) return;
      resetPoll();
    });

    const onPlay = (payload) => {
      if (payload.displayId === displayId) setSign(payload.sign || null);
    };
    const onSocketReady = () => fetchActive();
    socket.on("display_play", onPlay);
    socket.on("connect", onSocketReady);
    socket.on("reconnect", onSocketReady);

    const onFocus = () => fetchActive();
    const onVis = () => {
      fetchActive();
      if (alive) resetPoll();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pageshow", onFocus);

    return () => {
      alive = false;
      if (pollTimer) window.clearInterval(pollTimer);
      socket.off("display_play", onPlay);
      socket.off("connect", onSocketReady);
      socket.off("reconnect", onSocketReady);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pageshow", onFocus);
    };
  }, [displayId]);

  // Title
  useEffect(() => {
    document.title = sign?.name ? `SignUP Display - ${sign.name}` : "SignUP Display";
  }, [sign?.name]);

  // Track fullscreen state + baseline classes
  useEffect(() => {
    const onFullChange = () => setIsFull(document.fullscreenElement === document.documentElement);
    document.addEventListener("fullscreenchange", onFullChange);
    document.documentElement.classList.add("su-kiosk");
    document.body.classList.add("su-kiosk");
    return () => {
      document.removeEventListener("fullscreenchange", onFullChange);
      document.documentElement.classList.remove("su-kiosk");
      document.body.classList.remove("su-kiosk");
    };
  }, []);

  // Cursor inactivity timer
  useEffect(() => {
    const bump = () => {
      setCursorVisible(true);
      if (inactivityRef.current) clearTimeout(inactivityRef.current);
      if (cursorHideEnabled) {
        inactivityRef.current = setTimeout(() => setCursorVisible(false), Math.max(1, cursorSeconds) * 1000);
      }
    };
    bump();
    const events = ["mousemove", "mousedown", "touchstart", "keydown", "wheel"];
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));

    // settings changes from other pages
    const onStorage = (e) => {
      if (e.key === "su_cursor_hide_enabled") setCursorHideEnabled(e.newValue === "1");
      if (e.key === "su_cursor_hide_secs") {
        const v = parseInt(e.newValue || "3", 10);
        if (isFinite(v)) setCursorSeconds(Math.max(1, Math.min(99, v)));
      }
    };
    const onCustom = (e) => {
      const d = e.detail || {};
      if ("su_cursor_hide_enabled" in d) setCursorHideEnabled(!!d.su_cursor_hide_enabled);
      if ("su_cursor_hide_secs" in d) {
        const v = parseInt(d.su_cursor_hide_secs, 10);
        if (isFinite(v)) setCursorSeconds(Math.max(1, Math.min(99, v)));
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("su:settings_updated", onCustom);

    return () => {
      if (inactivityRef.current) clearTimeout(inactivityRef.current);
      events.forEach((ev) => window.removeEventListener(ev, bump));
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("su:settings_updated", onCustom);
    };
  }, [cursorHideEnabled, cursorSeconds]);

  // Paint OS-level areas to the sign bg (and remember for prepaint)
  useEffect(() => {
    const bg = sign?.bgColor || "#000000";
    // remember for the next cold start (PWA opens with correct bg)
    try { localStorage.setItem("su_last_bg", bg); } catch {}
    // set CSS var for root prepaint
    document.documentElement.style.setProperty("--su-bg", bg);
    // set body/html backgrounds as well
    const prevHtml = document.documentElement.style.backgroundColor;
    const prevBody = document.body.style.backgroundColor;
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    // theme-color tint
    const meta = document.querySelector('meta[name="theme-color"]');
    const prevTheme = meta?.getAttribute("content");
    if (meta) meta.setAttribute("content", bg);
    return () => {
      document.documentElement.style.backgroundColor = prevHtml;
      document.body.style.backgroundColor = prevBody;
      if (meta && prevTheme) meta.setAttribute("content", prevTheme);
    };
  }, [sign?.bgColor]);

  // Styles
  const bg = sign?.bgColor || "rgb(0, 0, 0)";
  const fg = sign?.textColor || "rgb(255, 255, 255)";
  const ff = sign?.fontFamily || "sans-serif";
  const plain = htmlToPlain(sign?.message || "");

  const outerStyle = {
    position: "fixed",
    inset: 0,
    width: "100vw",
    height: "100dvh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: bg,
    color: fg,
    fontFamily: ff,
    overflow: "hidden",
    cursor: cursorVisible ? "default" : "none",
    paddingTop: "env(safe-area-inset-top)",
    paddingBottom: "env(safe-area-inset-bottom)",
    paddingLeft: "env(safe-area-inset-left)",
    paddingRight: "env(safe-area-inset-right)",
    WebkitUserSelect: "none",
    userSelect: "none",
  };

  const innerWrapStyle = {
    width: "80vw",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  };

  const textStyle = {
    fontWeight: 700,
    textAlign: "center",
    wordBreak: "break-word",
    width: "100%",
    whiteSpace: "pre-wrap",
    lineHeight: 1,
    letterSpacing: "1px",
    fontSize: "10vw",
    margin: 0,
  };

  const fsBtnStyle = {
    position: "fixed",
    top: "calc(env(safe-area-inset-top) + 8px)",
    right: "calc(env(safe-area-inset-right) + 8px)",
    zIndex: 1100,
    width: 42,
    height: 42,
    border: "1px solid rgba(255,255,255,0.35)",
    borderRadius: 12,
    background: "rgba(0,0,0,0.15)",
    color: fg,
    display: isFull ? "none" : "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    WebkitTapHighlightColor: "transparent",
    backdropFilter: "blur(2px)",
  };

  return (
    <div style={outerStyle}>
      {/* Fullscreen button */}
      <button
        aria-label="Enter fullscreen"
        title="Enter fullscreen"
        style={fsBtnStyle}
        onClick={(e) => { e.stopPropagation(); requestAppFullscreen(); }}
        onTouchStart={(e) => { e.stopPropagation(); requestAppFullscreen(); }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="15 3 21 3 21 9" />
          <polyline points="9 21 3 21 3 15" />
          <line x1="21" y1="3" x2="14" y2="10" />
          <line x1="3" y1="21" x2="10" y2="14" />
        </svg>
      </button>

      {/* Bottom safe-area paint shim */}
      <div
        aria-hidden
        style={{
          position: "fixed",
          left: 0, right: 0, bottom: 0,
          height: "env(safe-area-inset-bottom)",
          background: bg,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />

      <div style={{ ...innerWrapStyle, flexDirection: "column" }}>
        <span style={sign?.blockTimer ? { ...textStyle, textAlign: "left", fontSize: "clamp(20px, 4vw, 8vh)", width: "100%" } : textStyle}>{plain || ""}</span>
        {sign?.blockTimer && <BreakClock />}
      </div>
    </div>
  );
}
