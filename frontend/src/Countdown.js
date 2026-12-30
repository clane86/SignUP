import React, { useEffect, useState, useRef } from "react";

export default function Countdown({ socket, source }) {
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
    const watch = () => socket.emit("watch_countdown", source);
    const disconnect = () => receive({ mode: "stale" });
    const onSample = ({ key, sample }) => { if (key === source) receive(sample); };
    socket.on("countdown_sample", onSample);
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
      socket.off("countdown_sample", onSample);
      if (socket.connected) socket.emit("leave_countdown", source);
    };
  }, [socket, source]);
  return <div style={{ width: "100%", textAlign: "center", fontFamily: "inherit" }}>
    <div role="timer" style={{ fontFamily: "inherit", fontWeight: 700, fontSize: "10.4vw", lineHeight: 1.05 }}>{view.text}</div>
    <div style={{ height: "6vh", minHeight: 24, background: "#343d41", overflow: "hidden", marginTop: "1vh" }}>
      <div style={{ width: (view.fill * 100) + "%", height: "100%", background: "#ff5d52" }} />
    </div>
  </div>;
}
