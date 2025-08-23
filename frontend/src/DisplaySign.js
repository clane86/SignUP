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

export function DisplaySign() {
  const { id: displayId } = useParams();
  const [sign, setSign] = useState(null);
  const displayRef = useRef(null);
  const [isFull, setIsFull] = useState(false);

  const htmlToPlain = (html) => {
    if (!html) return "";
    let s = String(html);
    s = s.replace(/<(br|BR)\s*\/?>/g, "\n");
    s = s.replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, "\n");
    s = s.replace(/<li[^>]*>/gi, "• ");
    s = s.replace(/<[^>]+>/g, "");
    const tmp = document.createElement("div"); tmp.innerHTML = s;
    s = tmp.textContent || tmp.innerText || "";
    s = s.replace(/\n{3,}/g, "\n\n");
    return s.trimEnd();
  };

  useEffect(() => {
    let alive = true;

    const fetchActive = () =>
      fetch(`/api/displays/${displayId}/active`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
        .then((data) => { if (alive) setSign(data.sign || null); })
        .catch((e) => console.error("fetch active failed:", e));

    // Initial fetch + quick retry (covers slow warm-ups)
    fetchActive().then(() => setTimeout(fetchActive, 400));

    // Live update from sockets
    const onPlay = (payload) => {
      if (payload.displayId === displayId) setSign(payload.sign || null);
    };
    socket.on("display_play", onPlay);

    // Refresh when tab becomes visible or window gains focus
    const onFocus = () => fetchActive();
    const onVis = () => { if (document.visibilityState === "visible") fetchActive(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);

    return () => {
      alive = false;
      socket.off("display_play", onPlay);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [displayId]);

  useEffect(() => {
    document.title = sign?.name ? `SignUP Display - ${sign.name}` : "SignUP Display";
  }, [sign?.name]);

  useEffect(() => {
    function onFullChange() { setIsFull(document.fullscreenElement === displayRef.current); }
    document.addEventListener("fullscreenchange", onFullChange);
    return () => document.removeEventListener("fullscreenchange", onFullChange);
  }, []);

  const goFullScreen = () => { if (displayRef.current?.requestFullscreen) displayRef.current.requestFullscreen(); };

  const bg = sign?.bgColor || "rgb(0, 0, 0)";
  const fg = sign?.textColor || "rgb(255, 255, 255)";
  const ff = sign?.fontFamily || "sans-serif";

  const outerStyle = {
    position: "fixed", top: 0, left: 0, width: "100vw", height: "100vh",
    display: "flex", alignItems: "center", justifyContent: "center",
    backgroundColor: bg, color: fg, fontFamily: ff, overflow: "hidden",
  };
  const buttonStyle = {
    position: "absolute", top: 16, right: 16,
    background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.3)",
    color: "#fff", padding: "6px 10px", cursor: "pointer", fontSize: 14, borderRadius: 4,
  };
  const innerWrapStyle = { width: "80vw", display: "flex", alignItems: "center", justifyContent: "center" };
  const textStyle = {
    fontWeight: 700, textAlign: "center", wordBreak: "break-word", width: "100%",
    whiteSpace: "pre-wrap", lineHeight: 1, letterSpacing: "1px", fontSize: "10vw", margin: 0,
  };

  const plain = htmlToPlain(sign?.message || "");

  return (
    <div ref={displayRef} style={outerStyle} onClick={goFullScreen}>
      {!isFull && (
        <button
          style={buttonStyle}
          onClick={(e) => { e.stopPropagation(); goFullScreen(); }}
          aria-label="Enter fullscreen" title="Enter fullscreen"
        >
          ⛶ Fullscreen
        </button>
      )}
      <div style={innerWrapStyle}>
        <span style={textStyle}>{plain || ""}</span>
      </div>
    </div>
  );
}
