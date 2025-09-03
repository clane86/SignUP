// frontend/src/EditSign.js
import React, { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import io from "socket.io-client";
import SettingsDialog from "./components/SettingsDialog";
import "react-quill/dist/quill.snow.css";
import "./ui.css";

const socket = io();
const fontFamilies = ["sans-serif","serif","monospace","cursive","fantasy","system-ui"];
const sanitizeId = (s) => (s || "").replace(/[^A-Za-z0-9_-]/g, "");

function lsBool(key, defTrue) {
  const v = localStorage.getItem(key);
  if (v === null) return !!defTrue;
  return v === "1";
}
function setLsBool(key, val) {
  localStorage.setItem(key, val ? "1" : "0");
  window.dispatchEvent(new CustomEvent("su:settings_updated", { detail: { [key]: val } }));
}
function setLsNum(key, num) {
  localStorage.setItem(key, String(num));
  window.dispatchEvent(new CustomEvent("su:settings_updated", { detail: { [key]: num } }));
}

// Error boundary to avoid blank page on editor crash
class Boundary extends React.Component {
  constructor(p){ super(p); this.state = { hasError:false, msg:"" }; }
  static getDerivedStateFromError(err){ return { hasError:true, msg:String(err) }; }
  componentDidCatch(err, info){ console.error("Editor error:", err, info); }
  render(){ return this.state.hasError
    ? <div className="su-card-meta" style={{color:"#fca5a5"}}>Editor crashed. Try switching signs or reloading.</div>
    : this.props.children; }
}

// Lazy loader for ReactQuill with fallback <textarea>
function SafeEditor({ value, onChange }) {
  const [RQuill, setRQuill] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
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
  if (!RQuill) return <div className="su-card-meta">Loading editor…</div>;
  return <RQuill theme="snow" value={value} onChange={onChange} readOnly={false} />;
}

export function EditSign() {
  const { id: displayId } = useParams();

  const [display, setDisplay] = useState(null);
  const [playlist, setPlaylist] = useState([]);
  const [activeIdHighlight, setActiveIdHighlight] = useState(null);
  const [openSettings, setOpenSettings] = useState(false);

  const [activeSignId, setActiveSignId] = useState(null);

  // Shared settings mirrors
  const [hideSearch, setHideSearch] = useState(() => lsBool("su_hide_search", true));
  const [followPlay, setFollowPlay] = useState(() => lsBool("su_follow_play", true));
  const [cursorHide, setCursorHide] = useState(() => lsBool("su_cursor_hide_enabled", true));
  const [cursorSecs, setCursorSecs] = useState(() => {
    const v = parseInt(localStorage.getItem("su_cursor_hide_secs") || "3", 10);
    return isFinite(v) ? Math.max(1, Math.min(99, v)) : 3;
  });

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

  // Sync settings if changed elsewhere
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === "su_hide_search") setHideSearch(e.newValue === null ? true : e.newValue === "1");
      if (e.key === "su_follow_play") setFollowPlay(e.newValue === null ? true : e.newValue === "1");
      if (e.key === "su_cursor_hide_enabled") setCursorHide(e.newValue === "1");
      if (e.key === "su_cursor_hide_secs") {
        const v = parseInt(e.newValue || "3", 10);
        if (isFinite(v)) setCursorSecs(Math.max(1, Math.min(99, v)));
      }
    };
    const onCustom = (e) => {
      const d = e.detail || {};
      if ("su_hide_search" in d) setHideSearch(!!d.su_hide_search);
      if ("su_follow_play" in d) setFollowPlay(!!d.su_follow_play);
      if ("su_cursor_hide_enabled" in d) setCursorHide(!!d.su_cursor_hide_enabled);
      if ("su_cursor_hide_secs" in d) {
        const v = parseInt(d.su_cursor_hide_secs, 10);
        if (isFinite(v)) setCursorSecs(Math.max(1, Math.min(99, v)));
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("su:settings_updated", onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("su:settings_updated", onCustom);
    };
  }, []);

  // Initial load + active sign + sockets
  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const r = await fetch(`/api/displays/${displayId}`);
        if (!r.ok) throw new Error(r.status);
        const data = await r.json();
        if (!alive) return;
        setDisplay({ id:data.id, name:data.name, activeSignId:data.activeSignId || null });
        setPlaylist(data.playlist || []);
      } catch (e) { console.error("load display:", e); }

      try {
        const r2 = await fetch(`/api/displays/${displayId}/active`);
        if (r2.ok) {
          const d = await r2.json();
          if (!alive) return;
          const active = d.sign || null;
          setActiveIdHighlight(active ? active.id : null);
          if (active) setActiveSignId(active.id);
        }
      } catch {}
    })();

    const onPlaylistUpdate = (payload) => {
      if (payload.displayId === displayId) setPlaylist(payload.playlist || []);
    };
    const onDisplayPlay = (payload) => {
      if (payload.displayId === displayId) {
        setActiveIdHighlight(payload.sign ? payload.sign.id : null);
        if (followPlay && payload.sign) setActiveSignId(payload.sign.id);
      }
    };
    socket.on("playlist_update", onPlaylistUpdate);
    socket.on("display_play", onDisplayPlay);

    return () => {
      alive = false;
      socket.off("playlist_update", onPlaylistUpdate);
      socket.off("display_play", onDisplayPlay);
    };
  }, [displayId, followPlay]);

  useEffect(() => {
    if (display?.name) document.title = `SignUP Editor - ${display.name}`;
  }, [display?.name]);

  useEffect(() => {
    const s = playlist.find((p) => p.id === activeSignId) || null;
    if (s) {
      setMessage(s.message || "");
      setTextColor(s.textColor || "#fff");
      setBgColor(s.bgColor || "#111");
      setFontFamily(s.fontFamily || "sans-serif");
    }
  }, [activeSignId, playlist]);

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

      const r2 = await fetch(`/api/displays/${displayId}`);
      if (r2.ok) {
        const data = await r2.json();
        setDisplay({ id:data.id, name:data.name, activeSignId:data.activeSignId || null });
        setPlaylist(data.playlist || []);
        const created = (data.playlist || []).find(s => s.signId === sid);
        if (created) setActiveSignId(created.id);
      }
    } catch (e) {
      console.error(e);
      alert("Could not add sign (Sign ID must be unique per display).");
    }
  };

  const saveActive = async () => {
    if (!activeSignId) return;
    if (saving) return;
    setSaving(true); setSaveMsg("");
    try {
      const r = await fetch(`/api/displays/${displayId}/signs/${activeSignId}`, {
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

  // DnD reorder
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

  const selectForEdit = (sign) => { if (sign) setActiveSignId(sign.id); };
  const playSign = async (sign) => {
    setActiveIdHighlight(sign.id);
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

  const handleAddEnter = (e) => {
    if (e.key === "Enter") { e.preventDefault(); addSign(); }
  };

  const activeSign = playlist.find(s => s.id === activeSignId) || null;

  // Settings handlers
  const toggleHideSearch = (nextHidden) => { setHideSearch(nextHidden); setLsBool("su_hide_search", nextHidden); };
  const toggleFollowPlay = (val) => { setFollowPlay(val); setLsBool("su_follow_play", val); };
  const toggleCursorHide = (val) => { setCursorHide(val); setLsBool("su_cursor_hide_enabled", val); };
  const changeCursorSecs = (n) => { const c = Math.max(1, Math.min(99, n || 3)); setCursorSecs(c); setLsNum("su_cursor_hide_secs", c); };

  return (
    <div className="su-page">
      <div className="su-container">

        <div className="su-header" style={{ marginBottom: 8 }}>
          <div className="su-brandline">
            <img src="/logo.png" alt="SignUP logo" className="su-logo" />
            <div className="su-title">Edit Display: {display.name}</div>
          </div>
          <div className="su-toolbar">
            <button className="su-iconbtn" aria-label="Open settings" onClick={()=>setOpenSettings(true)} title="Settings">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a 2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1z"/>
              </svg>
            </button>
          </div>
        </div>

        {/* Add-to-Playlist row */}
        <div className="su-controls-row">
          <div className="su-group">
            <span className="su-label">Name:</span>
            <input
              ref={nameRef}
              className="su-input"
              placeholder="e.g., Go"
              value={newSignName}
              onChange={onChangeName}
              onKeyDown={handleAddEnter}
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
              onKeyDown={handleAddEnter}
              pattern="^[A-Za-z0-9_-]+$"
              title="Allowed: letters, numbers, underscore (_), hyphen (-)"
              inputMode="text"
            />
          </div>
          <button className="su-btn" onClick={addSign}>Add to Playlist</button>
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
                onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => {
                  e.preventDefault();
                  const arr = [...playlist];
                  const from = idx;
                  const over = Number(e.currentTarget.dataset.over || idx);
                  if (from === over) return;
                  const [moved] = arr.splice(from, 1);
                  arr.splice(over, 0, moved);
                  setPlaylist(arr);
                  e.currentTarget.dataset.over = String(over);
                }}
                onDragEnd={async () => {
                  const orderIds = playlist.map((s2) => s2.id);
                  try {
                    await fetch(`/api/displays/${displayId}/reorder`, {
                      method: "POST",
                      headers: { "Content-Type":"application/json" },
                      body: JSON.stringify({ order: orderIds }),
                    });
                  } catch (e) { console.error("Reorder persist failed:", e); }
                }}
              >
                <div className="su-row" style={{ alignItems: "center" }}>
                  <span style={{ userSelect: "none", marginRight: 10 }}>⋮⋮</span>
                  <div>
                    <div style={{ fontWeight: 700 }}>{s.name}</div>
                    <div className="su-card-meta">ID: {s.signId}</div>
                  </div>
                </div>
                <div className="su-row">
                  <button className="su-btn su-btn-blue" onClick={() => { setActiveIdHighlight(s.id); fetch(`/api/displays/${displayId}/play/${s.id}`, { method: "POST" }); if (followPlay) setActiveSignId(s.id);} }>Play</button>
                  <button className="su-btn-ghost" onClick={() => setActiveSignId(s.id)}>Edit</button>
                  <button className="su-btn-ghost" style={{ borderColor:"#7f1d1d", color:"#fecaca" }} onClick={async () => { if (!window.confirm(`Delete sign "${s.name}"?`)) return; await fetch(`/api/displays/${displayId}/signs/${s.id}`, { method: "DELETE" }); if (activeSignId === s.id) setActiveSignId(null); if (activeIdHighlight === s.id) setActiveIdHighlight(null); }}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>

        {activeSignId && (
          <h2 className="su-title su-center" style={{ marginTop: 6, marginBottom: 8 }}>
            Edit Sign: {(playlist.find(s=>s.id===activeSignId)||{}).name}
          </h2>
        )}

        {/* Editor */}
        {activeSignId ? (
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
          </>
        ) : (
          <div className="su-card-meta">Select a sign in the playlist to edit.</div>
        )}

        <SettingsDialog
          open={openSettings}
          onClose={()=>setOpenSettings(false)}
          // Dashboard
          hideSearch={hideSearch}
          onToggleHideSearch={(v)=>{ setHideSearch(v); setLsBool("su_hide_search", v); }}
          // Editor
          followPlay={followPlay}
          onToggleFollowPlay={(v)=>{ setFollowPlay(v); setLsBool("su_follow_play", v); }}
          // Display (NEW)
          cursorHide={cursorHide}
          cursorSecs={cursorSecs}
          onToggleCursorHide={(v)=>{ setCursorHide(v); setLsBool("su_cursor_hide_enabled", v); }}
          onChangeCursorSecs={(n)=>{ const c = Math.max(1, Math.min(99, n||3)); setCursorSecs(c); setLsNum("su_cursor_hide_secs", c); }}
          onAfterRestore={() => window.location.reload()}
        />
      </div>
    </div>
  );
}
