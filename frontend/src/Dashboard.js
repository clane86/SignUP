// frontend/src/Dashboard.js
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import io from "socket.io-client";
import SettingsDialog from "./components/SettingsDialog";
import "./ui.css";

function lsBool(key, defTrue) {
  const v = localStorage.getItem(key);
  if (v === null) return !!defTrue;
  return v === "1";
}
function setLsBool(key, val) {
  localStorage.setItem(key, val ? "1" : "0");
  window.dispatchEvent(new CustomEvent("su:settings_updated", { detail: { [key]: val } }));
}

export function Dashboard() {
  const [displays, setDisplays] = useState({});
  const [order, setOrder] = useState([]);
  const [activeSignMap, setActiveSignMap] = useState({});
  const [newName, setNewName] = useState("");

  // Settings state (defaults: search hidden; followPlay on)
  const [hideSearch, setHideSearch] = useState(() => lsBool("su_hide_search", true));
  const [followPlay, setFollowPlay] = useState(() => lsBool("su_follow_play", true));
  const [openSettings, setOpenSettings] = useState(false);

  const [query, setQuery] = useState("");

  // Splash: show once per session, image-only, fade in + out; content appears after
  const [showSplash, setShowSplash] = useState(false);
  const [splashHiding, setSplashHiding] = useState(false);
  const [splashSrc, setSplashSrc] = useState("/splash.png");
  const splashTimers = useRef({ t1: null, t2: null });

  const socketRef = useRef(null);

  useEffect(() => { document.title = "SignUP Dashboard"; }, []);

  // Handle settings propagation from other pages/tabs
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === "su_hide_search") setHideSearch(e.newValue === null ? true : e.newValue === "1");
      if (e.key === "su_follow_play") setFollowPlay(e.newValue === null ? true : e.newValue === "1");
    };
    const onCustom = (e) => {
      const d = e.detail || {};
      if ("su_hide_search" in d) setHideSearch(!!d.su_hide_search);
      if ("su_follow_play" in d) setFollowPlay(!!d.su_follow_play);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("su:settings_updated", onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("su:settings_updated", onCustom);
    };
  }, []);

  // Splash lifecycle
  useEffect(() => {
    if (!sessionStorage.getItem("su_splash_shown")) {
      sessionStorage.setItem("su_splash_shown", "1");
      setShowSplash(true);           // mount overlay (fades in)
      setSplashHiding(false);
      splashTimers.current.t1 = setTimeout(() => setSplashHiding(true), 5000); // start fade-out
      splashTimers.current.t2 = setTimeout(() => setShowSplash(false), 6000);  // remove overlay, then render content
    }
    return () => {
      clearTimeout(splashTimers.current.t1);
      clearTimeout(splashTimers.current.t2);
    };
  }, []);

  const resetSplashNow = () => {
    // Clear flag and replay splash immediately (content will hide while it runs)
    sessionStorage.removeItem("su_splash_shown");
    clearTimeout(splashTimers.current.t1);
    clearTimeout(splashTimers.current.t2);
    setSplashSrc("/splash.png");
    setShowSplash(true);
    setSplashHiding(false);
    splashTimers.current.t1 = setTimeout(() => setSplashHiding(true), 5000);
    splashTimers.current.t2 = setTimeout(() => setShowSplash(false), 6000);
  };

  // Socket + data
  const attachSocket = () => {
    if (socketRef.current) return;
    const s = io();
    s.on("display_play", (payload) => {
      if (payload?.displayId) {
        const sid = payload?.sign?.signId ?? null;
        setActiveSignMap((m) => ({ ...m, [payload.displayId]: sid }));
      }
    });
    s.on("displays_update", (data) => {
      if (!data) return;
      setDisplays(data);
      const idsSortedByOrder = Object.values(data)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
        .map((d) => d.id);
      setOrder(idsSortedByOrder);
    });
    socketRef.current = s;
  };

  const fetchDisplays = () => {
    fetch("/api/displays")
      .then((res) => res.json())
      .then((data) => {
        setDisplays(data || {});
        const idsSortedByOrder = Object.values(data || {})
          .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
          .map((d) => d.id);
        setOrder(idsSortedByOrder);

        Promise.all(
          idsSortedByOrder.map(async (id) => {
            try {
              const r = await fetch(`/api/displays/${id}/active`);
              if (!r.ok) return [id, null];
              const d = await r.json();
              return [id, d?.sign?.signId || null];
            } catch { return [id, null]; }
          })
        ).then((pairs) => {
          const map = {};
          for (const [id, sid] of pairs) map[id] = sid;
          setActiveSignMap(map);
        });
      })
      .catch((e) => console.error("fetchDisplays failed:", e));
  };

  useEffect(() => {
    attachSocket();
    fetchDisplays();
    return () => {
      if (socketRef.current) {
        socketRef.current.off("display_play");
        socketRef.current.off("displays_update");
        socketRef.current.close();
        socketRef.current = null;
      }
      clearTimeout(splashTimers.current.t1);
      clearTimeout(splashTimers.current.t2);
    };
  }, []);

  const visibleIds = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return order;
    return order.filter((id) => (displays[id]?.name || "").toLowerCase().includes(q));
  }, [order, displays, query]);

  const addDisplay = () => {
    if (!newName.trim()) { alert("Please enter a name for the new display."); return; }
    fetch("/api/displays", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName.trim() }),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`Add display failed: ${r.status}`);
        setNewName("");
        fetchDisplays();
      })
      .catch((e) => { alert("Unable to add display."); console.error(e); });
  };

  const renameDisplay = (id) => {
    const name = prompt("Enter new display name:"); if (!name) return;
    fetch(`/api/displays/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    })
      .then((r) => { if (!r.ok) throw new Error(`Rename failed: ${r.status}`); fetchDisplays(); })
      .catch((e) => { alert("Unable to rename."); console.error(e); });
  };

  const deleteDisplay = (id) => {
    if (!window.confirm("Delete this display and all its signs?")) return;
    fetch(`/api/displays/${id}`, { method: "DELETE" })
      .then((r) => { if (!r.ok) throw new Error(`Delete failed: ${r.status}`); fetchDisplays(); })
      .catch((e) => { alert("Unable to delete."); console.error(e); });
  };

  // DnD reordering
  const dragFromRef = useRef(null);
  const onCardDragStart = (idx) => (e) => { dragFromRef.current = idx; e.dataTransfer.effectAllowed = "move"; };
  const onCardDragOver = (idx) => (e) => {
    e.preventDefault();
    const from = dragFromRef.current;
    if (from === null || from === idx) return;
    const arr = [...order];
    const [moved] = arr.splice(from, 1);
    arr.splice(idx, 0, moved);
    setOrder(arr);
    dragFromRef.current = idx;
  };
  const onCardDragEnd = async () => {
    if (dragFromRef.current === null) return;
    dragFromRef.current = null;
    try {
      await fetch("/api/displays/reorder", {
        method: "POST",
        headers: { "Content-Type":"application/json" },
        body: JSON.stringify({ order }),
      });
    } catch (e) {
      console.error("Display reorder persist failed:", e);
    }
  };

  // Settings handlers (persist + notify)
  const toggleHideSearch = (nextHidden) => {
    setHideSearch(nextHidden);
    setLsBool("su_hide_search", nextHidden);
  };
  const toggleFollowPlay = (val) => {
    setFollowPlay(val);
    setLsBool("su_follow_play", val);
  };

  return (
    <div className="su-page">
      {/* Splash overlay on a blank background; content only renders after fade-out */}
      {showSplash && (
        <div className={`su-splashWrap ${splashHiding ? "is-hiding" : "is-visible"}`}>
          <img
            className="su-splashImg"
            src={splashSrc}
            alt="SignUP splash"
            onError={() => setSplashSrc("/logo.png")}
          />
        </div>
      )}

      {!showSplash && (
        <div className="su-container">
          <div className="su-header">
            <div className="su-brandline">
              <img src="/logo.png" alt="SignUP logo" className="su-logo" />
              <div className="su-title">SignUP Dashboard</div>
            </div>
            <div className="su-toolbar">
              {!hideSearch && (
                <input
                  className="su-input"
                  style={{ minWidth: 220 }}
                  placeholder="Search displays…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              <button className="su-btn su-btn-blue" onClick={fetchDisplays}>Refresh</button>
              <button className="su-iconbtn" aria-label="Open settings" onClick={()=>setOpenSettings(true)} title="Settings">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/>
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06A2 2 0 1 1 7.04 3.3l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.39 1.26 1 1.51.2.09.42.13.64.13H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                </svg>
              </button>
            </div>
          </div>

          <form
            className="su-row"
            style={{ marginBottom: 14 }}
            onSubmit={(e) => { e.preventDefault(); addDisplay(); }}
          >
            <input
              className="su-input"
              style={{ flex: "1 1 480px", fontSize: 16 }}
              placeholder="New display name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button className="su-btn" type="submit">Add Display</button>
          </form>

          {order.length === 0 ? (
            <p style={{ color: "var(--ink-dim)" }}>No displays found.</p>
          ) : (
            <div className="su-grid">
              {order.map((id, idx) => {
                const d = displays[id];
                return (
                  <div
                    key={id}
                    className="su-card"
                    draggable
                    onDragStart={onCardDragStart(idx)}
                    onDragOver={onCardDragOver(idx)}
                    onDragEnd={onCardDragEnd}
                    style={{ cursor: "grab" }}
                  >
                    <div className="su-card-name">{d.name}</div>
                    <div className="su-card-meta">
                      Active Sign: {activeSignMap[id] ?? "—"}
                    </div>
                    <div className="su-row">
                      <Link className="su-btn su-btn-blue" to={`/display/${id}`}>Open Display</Link>
                      <Link className="su-btn-ghost" to={`/edit/${id}`}>Edit Playlist</Link>
                      <button className="su-btn-ghost" onClick={() => renameDisplay(id)}>Rename</button>
                      <button
                        className="su-btn-ghost"
                        style={{ borderColor: "#7f1d1d", color: "#fecaca" }}
                        onClick={() => deleteDisplay(id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Shared Settings */}
          <SettingsDialog
            open={openSettings}
            onClose={()=>setOpenSettings(false)}
            // Dashboard prefs
            hideSearch={hideSearch}
            onToggleHideSearch={toggleHideSearch}
            onAfterRestore={fetchDisplays}
            onResetSplash={resetSplashNow}
            // Editor pref (exposed here too)
            followPlay={followPlay}
            onToggleFollowPlay={toggleFollowPlay}
          />
        </div>
      )}
    </div>
  );
}
