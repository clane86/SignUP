// frontend/src/MobileSwitcher.js
import React, { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import io from "socket.io-client";
import "./ui.css";

// Robust socket config (works behind proxies/Unraid)
const socket = io({
  path: "/socket.io",
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 500,
});

export default function MobileSwitcher() {
  const { id: displayId } = useParams();
  const [display, setDisplay] = useState(null);
  const [playlist, setPlaylist] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const loadingRef = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    // Load display + playlist
    fetch(`/api/displays/${displayId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((data) => {
        if (!mounted.current) return;
        setDisplay({ id: data.id, name: data.name });
        setPlaylist(data.playlist || []);
      })
      .catch((e) => console.error("load display failed:", e));

    // Load active sign
    fetch(`/api/displays/${displayId}/active`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((data) => {
        if (!mounted.current) return;
        setActiveId(data.sign ? data.sign.id : null);
      })
      .catch((e) => console.error("load active failed:", e));

    // Live updates
    const onPlaylistUpdate = (payload) => {
      if (payload.displayId === displayId) setPlaylist(payload.playlist || []);
    };
    const onDisplayPlay = (payload) => {
      if (payload.displayId === displayId) setActiveId(payload.sign ? payload.sign.id : null);
    };
    socket.on("playlist_update", onPlaylistUpdate);
    socket.on("display_play", onDisplayPlay);

    return () => {
      mounted.current = false;
      socket.off("playlist_update", onPlaylistUpdate);
      socket.off("display_play", onDisplayPlay);
    };
  }, [displayId]);

  useEffect(() => {
    document.title = display?.name
      ? `SignUP Switcher - ${display.name}`
      : "SignUP Switcher";
  }, [display?.name]);

  const play = async (signId) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const r = await fetch(`/api/displays/${displayId}/play/${signId}`, { method: "POST" });
      if (!r.ok) throw new Error(`Play failed: ${r.status}`);
      // Optimistic; socket event will confirm activeId
      setActiveId(signId);
    } catch (e) {
      console.error(e);
      alert("Unable to switch—please try again.");
    } finally {
      loadingRef.current = false;
    }
  };

  if (!display) {
    return (
      <div className="su-page">
        <div className="su-container">Loading…</div>
      </div>
    );
  }

  return (
    <div className="su-page">
      <div className="su-container">
        {/* Brand header with logo.png + title (larger logo) */}
        <div className="su-header" style={{ marginBottom: 8 }}>
          <div className="su-brandline">
            <img src="/logo.png" alt="SignUP logo" className="su-logo" />
            <div className="su-title">Mobile Switcher: {display.name}</div>
          </div>
          <div className="su-toolbar">
            <Link className="su-btn su-btn-blue" to={`/display/${display.id}`}>Open Display</Link>
            <Link className="su-btn-ghost" to={`/edit/${display.id}`}>Edit</Link>
            <Link className="su-btn-ghost" to="/">Dashboard</Link>
          </div>
        </div>

        {/* Big, mobile-friendly buttons */}
        <div className="su-switcher-grid">
          {playlist.length === 0 && (
            <div className="su-card-meta" style={{ textAlign: "center", width: "100%" }}>
              No signs yet. Add signs to this display from the Edit page.
            </div>
          )}

          {playlist.map((s) => {
            const isActive = activeId === s.id;
            return (
              <button
                key={s.id}
                className={`su-bigbtn ${isActive ? "su-bigbtn-active" : ""}`}
                onClick={() => play(s.id)}
              >
                <div className="su-bigbtn-name">{s.name}</div>
                <div className="su-bigbtn-id">ID: {s.signId}</div>
                <div className="su-bigbtn-icon" aria-hidden>▶</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
