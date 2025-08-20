// frontend/src/EditSign.js
import React, { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import io from "socket.io-client";
import ReactQuill from "react-quill";
import "react-quill/dist/quill.snow.css";
import "./ui.css";

const socket = io();
const fontFamilies = ["sans-serif","serif","monospace","cursive","fantasy","system-ui"];

// Only allow letters, numbers, underscore, hyphen
const sanitizeId = (s) => (s || "").replace(/[^A-Za-z0-9_-]/g, "");

export function EditSign() {
  const { id: displayId } = useParams();

  const [display, setDisplay] = useState(null);
  const [playlist, setPlaylist] = useState([]);
  const [activeSign, setActiveSign] = useState(null);
  const [activeId, setActiveId] = useState(null); // highlight currently playing

  // New sign controls
  const [newSignName, setNewSignName] = useState("");
  const [newSignId, setNewSignId] = useState("");
  const [signIdTouched, setSignIdTouched] = useState(false);

  // Inputs refs to preserve focus/caret
  const nameRef = useRef(null);
  const idRef = useRef(null);

  // Editor fields
  const [message, setMessage] = useState("");
  const [textColor, setTextColor] = useState("#fff");
  const [bgColor, setBgColor] = useState("#111");
  const [fontFamily, setFontFamily] = useState("sans-serif");

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  // UX option: when ON, clicking Play also loads that sign into the editor
  const [followPlay, setFollowPlay] = useState(true);

  useEffect(() => {
    // fetch display + playlist
    fetch(`/api/displays/${displayId}`)
      .then((r) => r.json())
      .then((data) => {
        setDisplay({ id: data.id, name: data.name, activeSignId: data.activeSignId || null });
        setPlaylist(data.playlist || []);
        if (data.playlist && data.playlist.length) {
          selectForEdit(data.playlist[0]);
        }
      })
      .catch((e) => console.error(e));

    // fetch currently active sign (for highlight)
    fetch(`/api/displays/${displayId}/active`)
      .then((r) => r.json())
      .then((data) => setActiveId(data.sign ? data.sign.id : null))
      .catch(() => {});

    // sockets for playlist updates & active highlight
    const onPlaylistUpdate = (payload) => {
      if (payload.displayId === displayId) setPlaylist(payload.playlist || []);
    };
    const onDisplayPlay = (payload) => {
      if (payload.displayId === displayId) setActiveId(payload.sign ? payload.sign.id : null);
    };
    socket.on("playlist_update", onPlaylistUpdate);
    socket.on("display_play", onDisplayPlay);

    return () => {
      socket.off("playlist_update", onPlaylistUpdate);
      socket.off("display_play", onDisplayPlay);
    };
  }, [displayId]);

  useEffect(() => {
    if (display?.name) document.title = `SignUP Editor - ${display.name}`;
  }, [display]);

  /* ---------- New Sign helpers ---------- */

  // Auto-derive Sign ID from Name (sanitized), unless the user edited Sign ID manually
  useEffect(() => {
    if (!signIdTouched) setNewSignId(sanitizeId(newSignName));
  }, [newSignName, signIdTouched]);

  // Preserve focus/caret in Name field
  const onChangeName = (e) => {
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;
    setNewSignName(raw);
    if (!signIdTouched) setNewSignId(sanitizeId(raw));
    requestAnimationFrame(() => {
      if (nameRef.current) {
        nameRef.current.focus();
        try { nameRef.current.setSelectionRange(caret, caret); } catch {}
      }
    });
  };

  // Sanitize Sign ID and preserve caret
  const onChangeSignId = (e) => {
    setSignIdTouched(true);
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;
    const before = raw.slice(0, caret);
    const beforeSan = sanitizeId(before);
    const fullSan = sanitizeId(raw);
    setNewSignId(fullSan);
    const newCaret = beforeSan.length;
    requestAnimationFrame(() => {
      if (idRef.current) {
        idRef.current.focus();
        try { idRef.current.setSelectionRange(newCaret, newCaret); } catch {}
      }
    });
  };

  const addSign = async () => {
    const nm = newSignName.trim();
    const sid = sanitizeId(newSignId).trim();
    if (!nm) { alert("Please enter a Name for the new sign."); return; }
    if (!sid) { alert("Sign ID must use only A–Z, a–z, 0–9, _ or -."); return; }

    try {
      const r = await fetch(`/api/displays/${displayId}/signs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signId: sid, name: nm }),
      });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${t}`);
      }
      setNewSignName("");
      setNewSignId("");
      setSignIdTouched(false);
    } catch (e) {
      alert("Could not add sign (is that Sign ID already used in this display?).");
      console.error(e);
    }
  };

  /* ---------- Inline editor ---------- */

  const selectForEdit = (sign) => {
    setActiveSign(sign);
    setMessage(sign.message || "");
    setTextColor(sign.textColor || "#fff");
    setBgColor(sign.bgColor || "#111");
    setFontFamily(sign.fontFamily || "sans-serif");
  };

  const saveActive = async () => {
    if (!activeSign || saving) return;
    setSaving(true); setSaveMsg("");
    try {
      const r = await fetch(`/api/displays/${displayId}/signs/${activeSign.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, textColor, bgColor, fontFamily }),
      });
      if (!r.ok) throw new Error(`Save failed: ${r.status}`);
      setSaveMsg("Saved ✓");
      setTimeout(() => setSaveMsg(""), 1200);
    } catch (e) {
      console.error(e); setSaveMsg("Save failed");
    } finally {
      setSaving(false);
    }
  };

  /* ---------- Drag & Drop with live preview ---------- */
  const dragIndex = useRef(null);

  const onDragStart = (idx) => (e) => {
    dragIndex.current = idx;
    e.dataTransfer.effectAllowed = "move";
  };

  const onDragOver = (idx) => (e) => {
    e.preventDefault();
    const from = dragIndex.current;
    if (from === null || from === idx) return;
    const arr = [...playlist];
    const [moved] = arr.splice(from, 1);
    arr.splice(idx, 0, moved);
    setPlaylist(arr);
    dragIndex.current = idx;
  };

  const onDragEnd = async () => {
    if (dragIndex.current === null) return;
    const orderIds = playlist.map((s) => s.id);
    dragIndex.current = null;
    try {
      await fetch(`/api/displays/${displayId}/reorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order: orderIds }),
      });
    } catch (e) {
      console.error("Reorder persist failed:", e);
    }
  };

  /* ---------- Playback & delete ---------- */
  const playSign = async (sign) => {
    setActiveId(sign.id); // optimistic highlight
    await fetch(`/api/displays/${displayId}/play/${sign.id}`, { method: "POST" });
    if (followPlay) selectForEdit(sign);
  };

  const deleteSign = async (sign) => {
    if (!window.confirm(`Delete sign "${sign.name}"?`)) return;
    await fetch(`/api/displays/${displayId}/signs/${sign.id}`, { method: "DELETE" });
    if (activeSign?.id === sign.id) setActiveSign(null);
    if (activeId === sign.id) setActiveId(null);
  };

  if (!display) {
    return <div className="su-page"><div className="su-container">Loading…</div></div>;
  }

  return (
    <div className="su-page">
      <div className="su-container">
        {/* Main centered title */}
        <h2 className="su-title su-center">Edit Display: {display.name}</h2>

        {/* Add-to-Playlist row (Name first, sanitized Sign ID) */}
        <div className="su-controls-row">
          <div className="su-group">
            <span className="su-label">Name:</span>
            <input
              ref={nameRef}
              className="su-input"
              placeholder="e.g., Go"
              value={newSignName}
              onChange={onChangeName}
            />
          </div>
          <div className="su-group">
            <span className="su-label">Sign ID:</span>
            <input
              ref={idRef}
              className="su-input"
              placeholder="Auto-fills from Name (A–Z, 0–9, _ or -)"
              value={newSignId}
              onChange={onChangeSignId}
              pattern="^[A-Za-z0-9_-]+$"
              title="Allowed: letters, numbers, underscore (_), hyphen (-)"
              inputMode="text"
            />
          </div>

          <button className="su-btn" onClick={addSign}>Add to Playlist</button>
          <Link className="su-btn su-btn-blue" to={`/mobile/${display.id}`}>Mobile Switcher</Link>
          <Link className="su-btn su-btn-blue" to={`/display/${display.id}`}>Open Display</Link>
          {/* NEW: Back to Dashboard */}
          <Link className="su-btn-ghost" to="/">Back to Dashboard</Link>
        </div>

        {/* Playlist with live DnD preview and active highlight */}
        <div className="su-card" style={{ marginBottom: 10 }}>
          <div className="su-card-name">Playlist</div>
          {playlist.length === 0 && (
            <div className="su-card-meta">No signs yet. Add one above.</div>
          )}
          {playlist.map((s, idx) => {
            const isActive = s.id === activeId;
            return (
              <div
                key={s.id}
                className="su-row"
                style={{
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderTop: idx === 0 ? "none" : "1px solid var(--panel-border)",
                  padding: "10px 10px",
                  cursor: "grab",
                  borderRadius: 10,
                  background: isActive ? "rgba(34,197,94,0.12)" : "transparent",
                  boxShadow: isActive ? "0 0 0 1px rgba(34,197,94,0.35) inset" : "none",
                }}
                draggable
                onDragStart={onDragStart(idx)}
                onDragOver={onDragOver(idx)}
                onDragEnd={onDragEnd}
              >
                <div className="su-row" style={{ alignItems: "center" }}>
                  <span style={{ userSelect: "none", marginRight: 10 }}>⋮⋮</span>
                  <div>
                    <div style={{ fontWeight: 700 }}>{s.name}</div>
                    <div className="su-card-meta">ID: {s.signId}</div>
                  </div>
                </div>

                <div className="su-row">
                  <button className="su-btn su-btn-blue" onClick={() => playSign(s)}>Play</button>
                  <button className="su-btn-ghost" onClick={() => selectForEdit(s)}>Edit</button>
                  <button
                    className="su-btn-ghost"
                    style={{ borderColor: "#7f1d1d", color: "#fecaca" }}
                    onClick={() => deleteSign(s)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Toggle: Editor follows Play */}
        <div className="su-section" style={{ marginTop: 4, marginBottom: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={followPlay}
              onChange={(e) => setFollowPlay(e.target.checked)}
            />
            <span>Editor Follows Play Button</span>
          </label>
        </div>

        {/* SUB-HEADER: centered & same size as main title */}
        {activeSign && (
          <h2 className="su-title su-center" style={{ marginTop: 6, marginBottom: 8 }}>
            Edit Sign: {activeSign.name}
          </h2>
        )}

        {/* Inline editor for the currently selected sign */}
        {activeSign ? (
          <>
            <div className="su-controls-row">
              <div className="su-group">
                <span className="su-label">Text Color:</span>
                <input className="su-color" type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} />
              </div>
              <div className="su-group">
                <span className="su-label">Background:</span>
                <input className="su-color" type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
              </div>
              <div className="su-group">
                <span className="su-label">Font:</span>
                <select className="su-select" value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}>
                  {fontFamilies.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
            </div>

            <ReactQuill
              theme="snow"
              value={message}
              onChange={setMessage}
              preserveWhitespace={true}
              modules={{
                keyboard: { bindings: {
                  submit: { key: 13, shortKey: true, handler: () => { saveActive(); return false; } }
                }}
              }}
            />

            <div className="su-actions">
              <button className="su-btn" onClick={saveActive} disabled={saving}>
                {saving ? "Saving…" : "Update"}
              </button>
              <Link className="su-btn su-btn-blue" to={`/display/${display.id}`}>Open Display</Link>
              {saveMsg && (
                <span style={{ color: saveMsg.includes("fail") ? "crimson" : "lightgreen" }}>
                  {saveMsg}
                </span>
              )}
            </div>

            <div className="su-card-meta" style={{ marginTop: 6 }}>
              Editing: <strong>{activeSign.name}</strong> (ID: {activeSign.signId})
            </div>
          </>
        ) : (
          <div className="su-card-meta">Select a sign in the playlist to edit.</div>
        )}
      </div>
    </div>
  );
}
