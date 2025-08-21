// frontend/src/EditSign.js
import React, { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import io from "socket.io-client";
// Quill CSS is still fine to import up front
import "react-quill/dist/quill.snow.css";
import "./ui.css";

const socket = io();
const fontFamilies = ["sans-serif","serif","monospace","cursive","fantasy","system-ui"];
const sanitizeId = (s) => (s || "").replace(/[^A-Za-z0-9_-]/g, "");

// Error boundary so a production-only crash doesn't blank the page
class Boundary extends React.Component {
  constructor(p){ super(p); this.state = { hasError:false, msg:"" }; }
  static getDerivedStateFromError(err){ return { hasError:true, msg:String(err) }; }
  componentDidCatch(err, info){ console.error("Editor error:", err, info); }
  render(){ return this.state.hasError
    ? <div className="su-card-meta" style={{color:"#fca5a5"}}>Editor crashed. Try switching signs or reloading.</div>
    : this.props.children; }
}

// Lazy loader for ReactQuill with a guaranteed fallback <textarea>
function SafeEditor({ value, onChange }) {
  const [RQuill, setRQuill] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    // dynamic import moves ReactQuill into a separate chunk and avoids hard failures at app start
    import("react-quill")
      .then((mod) => { if (alive) setRQuill(() => mod.default || mod); })
      .catch((e) => { console.error("react-quill load failed:", e); if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  if (failed) {
    return (
      <textarea
        className="su-input"
        style={{ width: "100%", minHeight: 220 }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Editor fallback (React-Quill failed to load)."
      />
    );
  }
  if (!RQuill) {
    return <div className="su-card-meta">Loading editor…</div>;
  }
  // IMPORTANT: no dynamic 'modules' prop — keeps caret stable
  return <RQuill theme="snow" value={value} onChange={onChange} readOnly={false} />;
}

export function EditSign() {
  const { id: displayId } = useParams();

  const [display, setDisplay] = useState(null);
  const [playlist, setPlaylist] = useState([]);
  const [activeIdHighlight, setActiveIdHighlight] = useState(null); // currently playing highlight

  // selection is by unique ID (robust across refreshes)
  const [activeSignId, setActiveSignId] = useState(null);
  const activeSign = playlist.find(s => s.id === activeSignId) || null;

  // new-sign controls
  const [newSignName, setNewSignName] = useState("");
  const [newSignId, setNewSignId] = useState("");
  const [signIdTouched, setSignIdTouched] = useState(false);

  const nameRef = useRef(null);
  const idRef = useRef(null);

  // editor fields
  const [message, setMessage] = useState("");
  const [textColor, setTextColor] = useState("#fff");
  const [bgColor, setBgColor] = useState("#111");
  const [fontFamily, setFontFamily] = useState("sans-serif");

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [followPlay, setFollowPlay] = useState(true);

  // ----- data load + sockets -----
  useEffect(() => {
    fetch(`/api/displays/${displayId}`)
      .then(r => r.json())
      .then(data => {
        setDisplay({ id:data.id, name:data.name, activeSignId:data.activeSignId || null });
        setPlaylist(data.playlist || []);
        if (!activeSignId && data.playlist && data.playlist.length) {
          setActiveSignId(data.playlist[0].id);
        }
      })
      .catch((e) => console.error("load display:", e));

    fetch(`/api/displays/${displayId}/active`)
      .then(r => r.json())
      .then(d => setActiveIdHighlight(d.sign ? d.sign.id : null))
      .catch(() => {});

    const onPlaylistUpdate = (payload) => {
      if (payload.displayId === displayId) setPlaylist(payload.playlist || []);
    };
    const onDisplayPlay = (payload) => {
      if (payload.displayId === displayId) setActiveIdHighlight(payload.sign ? payload.sign.id : null);
    };
    socket.on("playlist_update", onPlaylistUpdate);
    socket.on("display_play", onDisplayPlay);
    return () => {
      socket.off("playlist_update", onPlaylistUpdate);
      socket.off("display_play", onDisplayPlay);
    };
  }, [displayId]); // eslint-disable-line

  useEffect(() => {
    if (display?.name) document.title = `SignUP Editor - ${display.name}`;
  }, [display]);

  // when activeSign changes, populate editor fields
  useEffect(() => {
    if (activeSign) {
      setMessage(activeSign.message || "");
      setTextColor(activeSign.textColor || "#fff");
      setBgColor(activeSign.bgColor || "#111");
      setFontFamily(activeSign.fontFamily || "sans-serif");
    }
  }, [activeSignId]); // eslint-disable-line

  // ===== new sign helpers
  useEffect(() => {
    if (!signIdTouched) setNewSignId(sanitizeId(newSignName));
  }, [newSignName, signIdTouched]);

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

  const onChangeSignId = (e) => {
    setSignIdTouched(true);
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;
    const beforeSan = sanitizeId(raw.slice(0, caret));
    const fullSan = sanitizeId(raw);
    setNewSignId(fullSan);
    requestAnimationFrame(() => {
      if (idRef.current) {
        try { idRef.current.setSelectionRange(beforeSan.length, beforeSan.length); } catch {}
      }
    });
  };

  const addSign = async () => {
    const nm = newSignName.trim();
    const sid = sanitizeId(newSignId).trim();
    if (!nm) return alert("Please enter a Name for the new sign.");
    if (!sid) return alert("Sign ID must use only A–Z, a–z, 0–9, _ or -.");

    try {
      const r = await fetch(`/api/displays/${displayId}/signs`, {
        method: "POST",
        headers: { "Content-Type":"application/json" },
        body: JSON.stringify({ signId: sid, name: nm }),
      });
      if (!r.ok) throw new Error(await r.text());
      setNewSignName("");
      setNewSignId("");
      setSignIdTouched(false);
    } catch (e) {
      console.error(e);
      alert("Could not add sign (Sign ID unique per display).");
    }
  };

  // ===== save
  const saveActive = async () => {
    if (!activeSign) return;
    if (saving) return;
    setSaving(true); setSaveMsg("");
    try {
      const r = await fetch(`/api/displays/${displayId}/signs/${activeSign.id}`, {
        method: "PUT",
        headers: { "Content-Type":"application/json" },
        body: JSON.stringify({ message, textColor, bgColor, fontFamily }),
      });
      if (!r.ok) throw new Error(`Save failed: ${r.status}`);
      setSaveMsg("Saved ✓");
      setTimeout(() => setSaveMsg(""), 1200);
    } catch (e) {
      console.error(e);
      setSaveMsg("Save failed");
    } finally {
      setSaving(false);
    }
  };

  // global Cmd/Ctrl+Enter → Save (doesn't touch Quill modules)
  useEffect(() => {
    const k = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        saveActive();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [saveActive]);

  // ===== DnD reorder
  const dragIndex = useRef(null);
  const onDragStart = (idx) => (e) => { dragIndex.current = idx; e.dataTransfer.effectAllowed = "move"; };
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
        headers: { "Content-Type":"application/json" },
        body: JSON.stringify({ order: orderIds }),
      });
    } catch (e) {
      console.error("Reorder persist failed:", e);
    }
  };

  // ===== Play / Delete
  const selectForEdit = (sign) => { if (sign) setActiveSignId(sign.id); };
  const playSign = async (sign) => {
    setActiveIdHighlight(sign.id); // optimistic
    await fetch(`/api/displays/${displayId}/play/${sign.id}`, { method: "POST" });
    if (followPlay) selectForEdit(sign);
  };
  const deleteSign = async (sign) => {
    if (!window.confirm(`Delete sign "${sign.name}"?`)) return;
    await fetch(`/api/displays/${displayId}/signs/${sign.id}`, { method: "DELETE" });
    if (activeSignId === sign.id) {
      const next = playlist.find(s => s.id !== sign.id);
      setActiveSignId(next ? next.id : null);
    }
    if (activeIdHighlight === sign.id) setActiveIdHighlight(null);
  };

  if (!display) {
    return <div className="su-page"><div className="su-container">Loading…</div></div>;
  }

  return (
    <div className="su-page">
      <div className="su-container">
        <h2 className="su-title su-center">Edit Display: {display.name}</h2>

        {/* Add-to-Playlist row */}
        <div className="su-controls-row">
          <div className="su-group">
            <span className="su-label">Name:</span>
            <input ref={nameRef} className="su-input" placeholder="e.g., Go" value={newSignName} onChange={onChangeName}/>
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
          <Link className="su-btn-ghost" to="/">Back to Dashboard</Link>
        </div>

        {/* Playlist */}
        <div className="su-card" style={{ marginBottom: 10 }}>
          <div className="su-card-name">Playlist</div>
          {playlist.length === 0 && <div className="su-card-meta">No signs yet. Add one above.</div>}
          {playlist.map((s, idx) => {
            const isActive = s.id === activeIdHighlight;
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
                  <button className="su-btn-ghost" style={{ borderColor:"#7f1d1d", color:"#fecaca" }} onClick={() => deleteSign(s)}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Toggle */}
        <div className="su-section" style={{ marginTop: 4, marginBottom: 10 }}>
          <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer" }}>
            <input type="checkbox" checked={followPlay} onChange={(e)=>setFollowPlay(e.target.checked)} />
            <span>Editor Follows Play Button</span>
          </label>
        </div>

        {activeSign && (
          <h2 className="su-title su-center" style={{ marginTop: 6, marginBottom: 8 }}>
            Edit Sign: {activeSign.name}
          </h2>
        )}

        {/* Editor */}
        {activeSign ? (
          <>
            <div className="su-controls-row">
              <div className="su-group">
                <span className="su-label">Text Color:</span>
                <input className="su-color" type="color" value={textColor} onChange={(e)=>setTextColor(e.target.value)}/>
              </div>
              <div className="su-group">
                <span className="su-label">Background:</span>
                <input className="su-color" type="color" value={bgColor} onChange={(e)=>setBgColor(e.target.value)}/>
              </div>
              <div className="su-group">
                <span className="su-label">Font:</span>
                <select className="su-select" value={fontFamily} onChange={(e)=>setFontFamily(e.target.value)}>
                  {fontFamilies.map((f)=> <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
            </div>

            <Boundary>
              <SafeEditor value={message} onChange={setMessage} />
            </Boundary>

            <div className="su-actions">
              <button className="su-btn" onClick={saveActive} disabled={saving}>
                {saving ? "Saving…" : "Update"}
              </button>
              <Link className="su-btn su-btn-blue" to={`/display/${display.id}`}>Open Display</Link>
              {saveMsg && (
                <span style={{ color: saveMsg.includes("fail") ? "crimson" : "lightgreen" }}>{saveMsg}</span>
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
