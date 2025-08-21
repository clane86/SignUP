import React, { useEffect, useState, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import io from "socket.io-client";
import "./ui.css";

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
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    // load display + playlist
    fetch(`/api/displays/${displayId}`)
      .then((r) => r.json())
      .then((data) => {
        if (!mounted.current) return;
        setDisplay({ id: data.id, name: data.name });
        setPlaylist(data.playlist || []);
      })
      .catch(console.error);

    // load active sign
    fetch(`/api/displays/${displayId}/active`)
      .then((r) => r.json())
      .then((data) => {
        if (!mounted.current) return;
        setActiveId(data.sign ? data.sign.id : null);
      })
      .catch(console.error);

    // live updates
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
    try {
      const r = await fetch(`/api/displays/${displayId}/play/${signId}`, { method: "POST" });
      if (!r.ok) throw new Error(`Play failed: ${r.status}`);
      // socket will confirm by flipping activeId
    } catch (e) {
      console.error(e);
      alert("Unable to switch—please try again.");
    }
  };

  return (
    <div className="su-page">
      <div className="su-container">
        <div className="su-mobile-header">
          <h2 className="su-title su-center">
            {display?.name ? `Mobile Switcher: ${display.name}` : "Mobile Switcher"}
          </h2>
          <div className="su-toolbar su-center" style={{ justifyContent: "center", gap: 12 }}>
            <Link className="su-btn-ghost" to="/">Dashboard</Link>
            {display && (
              <>
                <Link className="su-btn-ghost" to={`/edit/${display.id}`}>Edit</Link>
                <Link className="su-btn su-btn-blue" to={`/display/${display.id}`}>Open Display</Link>
              </>
            )}
          </div>
        </div>

        {/* Big tap targets */}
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
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
