import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import io from "socket.io-client";
import ReactQuill from "react-quill";
import "react-quill/dist/quill.snow.css";
import "./ui.css";

const socket = io();
const fontFamilies = ["sans-serif","serif","monospace","cursive","fantasy","system-ui"];

export function EditSign() {
  const { id: displayId } = useParams();

  const [display, setDisplay] = useState(null);
  const [playlist, setPlaylist] = useState([]);
  const [activeSign, setActiveSign] = useState(null); // which sign is being edited in the editor

  // new sign inputs
  const [newSignId, setNewSignId] = useState("");
  const [newSignName, setNewSignName] = useState("");

  // editor fields
  const [message, setMessage] = useState("");
  const [textColor, setTextColor] = useState("#fff");
  const [bgColor, setBgColor] = useState("#111");
  const [fontFamily, setFontFamily] = useState("sans-serif");

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  useEffect(() => {
    // fetch display + playlist
    fetch(`/api/displays/${displayId}`)
      .then((r) => r.json())
      .then((data) => {
        setDisplay({ id: data.id, name: data.name, activeSignId: data.activeSignId || null });
        setPlaylist(data.playlist || []);
        if (data.playlist && data.playlist.length) {
          // load first sign into editor by default
          selectForEdit(data.playlist[0]);
        }
      })
      .catch((e) => console.error(e));

    const onPlaylistUpdate = (payload) => {
      if (payload.displayId === displayId) setPlaylist(payload.playlist || []);
    };
    socket.on("playlist_update", onPlaylistUpdate);

    return () => {
      socket.off("playlist_update", onPlaylistUpdate);
    };
  }, [displayId]);

  useEffect(() => {
    if (display?.name) document.title = `SignUP Editor - ${display.name}`;
  }, [display]);

  /* ---------- Editor helpers ---------- */
  const selectForEdit = (sign) => {
    setActiveSign(sign);
    setMessage(sign.message || "");
    setTextColor(sign.textColor || "#fff");
    setBgColor(sign.bgColor || "#111");
    setFontFamily(sign.fontFamily || "sans-serif");
  };

  const saveActive = async () => {
    if (!activeSign) return;
    if (saving) return;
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

  // Cmd/Ctrl + Enter to save
  const onKeyDownCapture = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault(); saveActive();
    }
  };

  /* ---------- Playlist CRUD ---------- */
  const addSign = async () => {
    const sid = newSignId.trim();
    const nm = (newSignName.trim() || sid);
    if (!sid) { alert("Please enter a Sign ID (e.g., Go, Caution, Stop)"); return; }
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
      setNewSignId(""); setNewSignName("");
    } catch (e) {
      alert("Could not add sign (duplicate Sign ID?)");
      console.error(e);
    }
  };

  const playSign = async (sign) => {
    await fetch(`/api/displays/${displayId}/play/${sign.id}`, { method: "POST" });
    // Display windows listening to socket 'display_play' will update live
  };

  const deleteSign = async (sign) => {
    if (!window.confirm(`Delete sign "${sign.name}"?`)) return;
    await fetch(`/api/displays/${displayId}/signs/${sign.id}`, { method: "DELETE" });
    if (activeSign?.id === sign.id) setActiveSign(null);
  };

  /* ---------- Drag and Drop reordering ---------- */
  const dragItem = useRef(null);
  const dragOverItem = useRef(null);

  const onDragStart = (idx) => () => { dragItem.current = idx; };
  const onDragEnter = (idx) => () => { dragOverItem.current = idx; };
  const onDragEnd = async () => {
    const from = dragItem.current, to = dragOverItem.current;
    dragItem.current = null; dragOverItem.current = null;
    if (from == null || to == null || from === to) return;
    const arr = [...playlist];
    const [moved] = arr.splice(from, 1);
    arr.splice(to, 0, moved);
    setPlaylist(arr); // optimistic
    // send new order (array of internal IDs)
    await fetch(`/api/displays/${displayId}/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: arr.map(s => s.id) }),
    });
  };

  if (!display) return <div className="su-page"><div className="su-container">Loading…</div></div>;

  return (
    <div className="su-page" onKeyDownCapture={onKeyDownCapture}>
      <div className="su-container">
        {/* Centered title */}
        <h2 className="su-title su-center">Edit Display: {display.name}</h2>

        // inside the top controls row near Add to Playlist / Open Display
        <Link className="su-btn su-btn-blue" to={`/mobile/${display.id}`}>
        Mobile Switcher
        </Link>


        {/* New sign controls */}
        <div className="su-controls-row">
          <div className="su-group">
            <span className="su-label">Sign ID:</span>
            <input className="su-input" placeholder="e.g., Go" value={newSignId}
                   onChange={(e) => setNewSignId(e.target.value)} />
          </div>
          <div className="su-group">
            <span className="su-label">Name:</span>
            <input className="su-input" placeholder="optional (defaults to Sign ID)" value={newSignName}
                   onChange={(e) => setNewSignName(e.target.value)} />
          </div>
          <button className="su-btn" onClick={addSign}>Add to Playlist</button>
          <Link className="su-btn su-btn-blue" to={`/display/${displayId}`}>Open Display</Link>
        </div>

        {/* Playlist with drag handles */}
        <div className="su-card" style={{ marginBottom: 16 }}>
          <div className="su-card-name">Playlist</div>
          {playlist.length === 0 && (
            <div className="su-card-meta">No signs yet. Add one above.</div>
          )}
          {playlist.map((s, idx) => (
            <div
              key={s.id}
              className="su-row"
              style={{
                alignItems: "center",
                justifyContent: "space-between",
                borderTop: idx === 0 ? "none" : "1px solid var(--panel-border)",
                padding: "10px 0"
              }}
              draggable
              onDragStart={onDragStart(idx)}
              onDragEnter={onDragEnter(idx)}
              onDragEnd={onDragEnd}
            >
              <div className="su-row" style={{ alignItems: "center" }}>
                <span style={{ cursor: "grab", userSelect: "none", marginRight: 10 }}>⋮⋮</span>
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
          ))}
        </div>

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
              <Link className="su-btn su-btn-blue" to={`/display/${displayId}`}>Open Display</Link>
            </div>

            <div className="su-card-meta" style={{ marginTop: 6 }}>
              Editing: <strong>{activeSign.name}</strong> (ID: {activeSign.signId})
            </div>
            {saveMsg && (
              <div style={{ marginTop: 6, color: saveMsg.includes("fail") ? "crimson" : "lightgreen" }}>
                {saveMsg}
              </div>
            )}
          </>
        ) : (
          <div className="su-card-meta">Select a sign in the playlist to edit.</div>
        )}
      </div>
    </div>
  );
}
