// frontend/src/EditSign.js
import React, { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import io from "socket.io-client";
import SettingsDialog from "./components/SettingsDialog";
import "./ui.css";

const socket = io();
const fontFamilies = ["sans-serif","serif","monospace","cursive","fantasy","system-ui"];
const sanitizeId = (s) => (s || "").replace(/[^A-Za-z0-9_-]/g, "");

function parseHmsToSec(hms, fallbackSec = 20) {
  const s = String(hms || "").trim();
  const m = s.match(/^\s*(\d{1,2}):(\d{2}):(\d{2})\s*$/);
  if (!m) return fallbackSec;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const ss = parseInt(m[3], 10);
  if (![hh, mm, ss].every(Number.isFinite)) return fallbackSec;
  return Math.max(1, Math.min(24 * 60 * 60, hh * 3600 + mm * 60 + ss));
}
function secToHms(sec) {
  const n = Number(sec);
  const s = Number.isFinite(n) ? Math.max(0, Math.min(24 * 60 * 60, Math.floor(n))) : 0;
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}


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

function safeParseJson(str, fallback = {}) {
  try {
    if (!str) return fallback;
    const v = JSON.parse(str);
    return v && typeof v === "object" ? v : fallback;
  } catch {
    return fallback;
  }
}

function splitDisplayConfig(configJson) {
  const cfg = safeParseJson(configJson || "", {});
  const ledDefaults = { ...cfg };
  delete ledDefaults.automationMode;
  delete ledDefaults.defaultSignTimeSec;

  const rawDefault = Number(cfg.defaultSignTimeSec ?? 20);
  const defaultSignTimeSec = Number.isFinite(rawDefault)
    ? Math.max(1, Math.min(24 * 60 * 60, Math.floor(rawDefault)))
    : 20;

  return {
    ledDefaults,
    automationMode: String(cfg.automationMode || "manual").toLowerCase() === "auto" ? "auto" : "manual",
    defaultSignTimeSec,
  };
}

function formatCountdownMs(ms) {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  const hundredths = String(Math.floor((safeMs % 1000) / 10)).padStart(2, "0");
  return `${minutes}:${seconds}:${hundredths}`;
}

function PlayGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.14v13.72c0 .74.8 1.2 1.44.82l10.08-6.86a.95.95 0 0 0 0-1.64L9.44 4.32A.95.95 0 0 0 8 5.14Z" />
    </svg>
  );
}

function stripHtmlToText(html) {
  if (!html) return "";
  return String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function htmlToEditableText(html) {
  if (!html) return "";
  const text = String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<div[^>]*>/gi, "")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return text.replace(/^\n+|\n+$/g, "");
}

function normalizeLedText(rawText, multilineMode) {
  const t = String(rawText || "");
  if (String(multilineMode || "").toLowerCase() === "newline") return t;
  return t.replace(/\s*\n+\s*/g, " ").replace(/\s{2,}/g, " ").trim();
}

function estimateLedScrollRuntimeMs(text, scrollMs) {
  const ms = Number(scrollMs ?? 35);
  const stepMs = Number.isFinite(ms) ? Math.max(5, Math.min(500, ms)) : 35;
  const lines = String(text || "").split(/\n/);
  const longest = lines.reduce((m, s) => Math.max(m, (s || "").length), 0);
  const chars = Math.max(1, longest);
  const px = 64 + chars * 6;
  return Math.min(10 * 60 * 1000, Math.max(1000, Math.floor(px * stepMs + 500)));
}

function StopGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2.5" />
    </svg>
  );
}

function PrevGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="5" y="5.5" width="2.5" height="13" rx="1.25" />
      <path d="M18 6.25c0-.69-.75-1.13-1.35-.79L8.3 10.23a.9.9 0 0 0 0 1.54l8.35 4.77a.9.9 0 0 0 1.35-.79V6.25Z" />
    </svg>
  );
}

function NextGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 6.25c0-.69.75-1.13 1.35-.79l8.35 4.77a.9.9 0 0 1 0 1.54l-8.35 4.77A.9.9 0 0 1 6 15.75V6.25Z" />
      <rect x="16.5" y="5.5" width="2.5" height="13" rx="1.25" />
    </svg>
  );
}

class Boundary extends React.Component {
  constructor(p){ super(p); this.state = { hasError:false, msg:"" }; }
  static getDerivedStateFromError(err){ return { hasError:true, msg:String(err) }; }
  componentDidCatch(err, info){ console.error("Editor error:", err, info); }
  render(){ return this.state.hasError
    ? <div className="su-card-meta" style={{color:"#fca5a5"}}>Editor crashed. Try switching signs or reloading.</div>
    : this.props.children; }
}

export function EditSign() {
  const { id: displayId } = useParams();

  const [display, setDisplay] = useState(null);
  const [playlist, setPlaylist] = useState([]);
  const [activeIdHighlight, setActiveIdHighlight] = useState(null);
  const [openSettings, setOpenSettings] = useState(false);

  const [activeSignId, setActiveSignId] = useState(null);
  const [editorOpen, setEditorOpen] = useState(true);

  // Display LED configuration + per-sign overrides
  const [displayType, setDisplayType] = useState("browser"); // 'browser' | 'led'
  const [ledEndpoint, setLedEndpoint] = useState("");
  const [ledDefaults, setLedDefaults] = useState({});
  const [ledOverrides, setLedOverrides] = useState({});
  const [ledSettingsOpen, setLedSettingsOpen] = useState(false);
  const [ledOverridesOpen, setLedOverridesOpen] = useState(false);
  const [ledAssets, setLedAssets] = useState([]);

  // Playlist automation (stored in displays.configJson alongside LED defaults)
  const [automationMode, setAutomationMode] = useState("manual"); // 'manual' | 'auto'
  const [defaultSignTimeHms, setDefaultSignTimeHms] = useState("00:00:20");

  // Per-sign custom runtime
  const [useCustomRuntime, setUseCustomRuntime] = useState(false);
  const [customRuntimeHms, setCustomRuntimeHms] = useState("00:00:20");
  const [automationStatus, setAutomationStatus] = useState(null);
  const [automationTick, setAutomationTick] = useState(Date.now());
  const [localAutomationCycle, setLocalAutomationCycle] = useState(null);

  const openEditorForSign = (signId) => {
    setActiveSignId(signId);
    setEditorOpen(true);
  };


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
  const messageRef = useRef(null);

  // editor fields
  const [message, setMessage] = useState("");
  const [textColor, setTextColor] = useState("#ffffff");
  const [bgColor, setBgColor] = useState("#000000");
  const [fontFamily, setFontFamily] = useState("sans-serif");
  const [pickerMode, setPickerMode] = useState("");
  const [pickerSearch, setPickerSearch] = useState("");
  const [variablesList, setVariablesList] = useState([]);
  const [variablesLoading, setVariablesLoading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  const applyDisplayData = (data) => {
    setDisplay({ id:data.id, name:data.name, activeSignId:data.activeSignId || null });
    setPlaylist(data.playlist || []);
    setDisplayType(data.type || "browser");
    setLedEndpoint(data.endpoint || "");
    const cfg = splitDisplayConfig(data.configJson || "");
    setLedDefaults(cfg.ledDefaults);
    setAutomationMode(cfg.automationMode);
    setDefaultSignTimeHms(secToHms(cfg.defaultSignTimeSec));
    setAutomationStatus(data.automation || null);
  };

  const refreshDisplay = async () => {
    const r = await fetch(`/api/displays/${displayId}`);
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    applyDisplayData(data);
    return data;
  };

  const loadLedAssets = async () => {
    try {
      const r = await fetch("/api/led-assets");
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      setLedAssets(Array.isArray(data.assets) ? data.assets : []);
    } catch (e) {
      console.error("load led assets:", e);
      setLedAssets([]);
    }
  };

  const loadVariablesList = async () => {
    setVariablesLoading(true);
    try {
      const r = await fetch("/api/variables");
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      const next = Array.isArray(data.items)
        ? data.items.map((row) => ({
            key: String(row.key || ""),
            value: String(row.value ?? ""),
            label: String(row.label ?? ""),
            description: String(row.description ?? ""),
          }))
        : Object.entries(data.variables || {}).map(([key, value]) => ({
            key,
            value: String(value ?? ""),
            label: "",
            description: "",
          }));
      next.sort((a, b) => a.key.localeCompare(b.key));
      setVariablesList(next);
    } catch (e) {
      console.error("load variables:", e);
      setVariablesList([]);
    } finally {
      setVariablesLoading(false);
    }
  };

  const loadAutomationStatus = async () => {
    try {
      const r = await fetch(`/api/displays/${displayId}/automation`);
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      if (data?.mode) setAutomationMode(data.mode === "auto" ? "auto" : "manual");
      setAutomationStatus(data);
    } catch (e) {
      console.error("load automation:", e);
    }
  };

  const computeRuntimeMsForSign = (signId) => {
    const sign = playlist.find((s) => s.id === signId);
    if (!sign) return Math.max(1000, parseHmsToSec(defaultSignTimeHms, 20) * 1000);

    let runtimeMs = ((sign.useCustomRuntime ? Number(sign.customRuntimeSec) : NaN) || parseHmsToSec(defaultSignTimeHms, 20)) * 1000;
    if (displayType === "led") {
      const perLed = safeParseJson(sign.ledConfigJson || "", {});
      const merged = { ...ledDefaults, ...perLed };
      if (merged.advanceAfterScroll && String(merged.effect || "static").toLowerCase() === "scroll") {
        const text = normalizeLedText(stripHtmlToText(sign.message || ""), merged.multiline);
        runtimeMs = Math.max(runtimeMs, estimateLedScrollRuntimeMs(text, merged.scrollMs ?? 35));
      }
    }

    return Math.max(1000, runtimeMs);
  };

  const syncLocalAutomationCycle = (signId) => {
    if (!signId) {
      setLocalAutomationCycle(null);
      return;
    }
    const mode = automationStatus?.mode || automationMode || "manual";
    if (mode !== "auto") return;

    setLocalAutomationCycle({
      signId,
      startedAt: Date.now(),
      durationMs: computeRuntimeMsForSign(signId),
    });
  };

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
        applyDisplayData(data);
      } catch (e) { console.error("load display:", e); }

      try {
        const r2 = await fetch(`/api/displays/${displayId}/active`);
        if (r2.ok) {
          const d = await r2.json();
          if (!alive) return;
          const active = d.sign || null;
          setActiveIdHighlight(active ? active.id : null);
          if (active) openEditorForSign(active.id);
        }
      } catch {}

      loadLedAssets().catch(() => {});

    })();

    const onPlaylistUpdate = (payload) => {
      if (payload.displayId === displayId) setPlaylist(payload.playlist || []);
    };
    const onDisplayPlay = (payload) => {
      if (payload.displayId === displayId) {
        setActiveIdHighlight(payload.sign ? payload.sign.id : null);
        syncLocalAutomationCycle(payload.sign ? payload.sign.id : null);
        loadAutomationStatus();
      }
    };
    socket.on("playlist_update", onPlaylistUpdate);
    socket.on("display_play", onDisplayPlay);

    return () => {
      alive = false;
      socket.off("playlist_update", onPlaylistUpdate);
      socket.off("display_play", onDisplayPlay);
    };
  }, [displayId]);

  useEffect(() => {
    if (display?.name) document.title = `SignUP Editor - ${display.name}`;
  }, [display?.name]);

  useEffect(() => {
    const liveMode = automationStatus?.mode || automationMode || "manual";
    const hasLiveTimer = !!automationStatus?.dueAt || !!localAutomationCycle;
    if (liveMode !== "auto" || !hasLiveTimer) return;
    setAutomationTick(Date.now());
    const timer = window.setInterval(() => setAutomationTick(Date.now()), 50);
    return () => window.clearInterval(timer);
  }, [automationStatus?.dueAt, automationStatus?.mode, automationMode, localAutomationCycle]);

  useEffect(() => {
    const liveMode = automationStatus?.mode || automationMode || "manual";
    if (liveMode !== "auto") return;
    loadAutomationStatus();
    const timer = window.setInterval(() => {
      loadAutomationStatus();
    }, 500);
    return () => window.clearInterval(timer);
  }, [displayId, automationStatus?.mode, automationMode]);

  // When selecting a sign, load editor fields + LED overrides
  useEffect(() => {
    const s = playlist.find((p) => p.id === activeSignId) || null;
    if (s) {
      setMessage(htmlToEditableText(s.message || ""));
      setTextColor(s.textColor || "#fff");
      setBgColor(s.bgColor || "#111");
      setFontFamily(s.fontFamily || "sans-serif");
      setLedOverrides(safeParseJson(s.ledConfigJson || "", {}));
      setUseCustomRuntime(!!s.useCustomRuntime);
      setCustomRuntimeHms(secToHms(s.customRuntimeSec ?? 20));
    } else {
      setLedOverrides({});
      setUseCustomRuntime(false);
      setCustomRuntimeHms("00:00:20");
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

      const data = await refreshDisplay();
      if (data) {
        const created = (data.playlist || []).find(s => s.signId === sid);
      if (created) openEditorForSign(created.id);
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
      const payload = {
        message,
        textColor,
        bgColor,
        fontFamily,
        useCustomRuntime: !!useCustomRuntime,
        customRuntimeSec: useCustomRuntime ? parseHmsToSec(customRuntimeHms, 20) : null,
        ...(displayType === "led" ? { ledConfig: ledOverrides } : {})
      };

      const r = await fetch(`/api/displays/${displayId}/signs/${activeSignId}`, {
        method: "PUT",
        headers: { "Content-Type":"application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error(`Save failed: ${r.status}`);
      setSaveMsg("Saved ✓");
      loadAutomationStatus();
      setTimeout(() => setSaveMsg(""), 1200);
    } catch (e) {
      console.error(e);
      setSaveMsg("Save failed");
    } finally {
      setSaving(false);
    }
  };

  // Ctrl/Cmd+Enter to save
  useEffect(() => {
    const k = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        saveActive();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [activeSignId, message, textColor, bgColor, fontFamily, ledOverrides, displayType, useCustomRuntime, customRuntimeHms]);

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
    dragIndex.current = null;
    try {
      await fetch(`/api/displays/${displayId}/reorder`, {
        method: "POST",
        headers: { "Content-Type":"application/json" },
        body: JSON.stringify({ order: playlist.map(s => s.id) }),
      });
    } catch (e) {
      console.error("reorder failed:", e);
    }
  };

  const playSign = async (sign) => {
    try {
      setActiveIdHighlight(sign.id);
      const r = await fetch(`/api/displays/${displayId}/play/${sign.id}`, { method: "POST" });
      if (!r.ok) throw new Error(`Play failed: ${r.status}`);
      const data = await r.json();
      if (data.automation) setAutomationStatus(data.automation);
      syncLocalAutomationCycle(sign.id);
    } catch (e) {
      console.error("playSign:", e);
      alert("Failed to play that sign.");
    }
  };

  const getStepTarget = (direction) => {
    if (!playlist.length) return null;
    const currentId = activeIdHighlight || automationStatus?.activeSignId || display?.activeSignId || null;
    const currentIndex = playlist.findIndex((s) => s.id === currentId);
    const delta = direction === "prev" ? -1 : 1;
    const targetIndex =
      currentIndex < 0
        ? (delta < 0 ? playlist.length - 1 : 0)
        : (currentIndex + delta + playlist.length) % playlist.length;
    return playlist[targetIndex] || null;
  };

  const stepPlaylist = async (direction) => {
    const path = direction === "prev" ? "prev" : "next";
    try {
      const r = await fetch(`/api/displays/${displayId}/${path}`, { method: "POST" });
      if (!r.ok) throw new Error(`${path} failed: ${r.status}`);
      const data = await r.json();
      if (data.automation) setAutomationStatus(data.automation);
      if (data.success === false && data.reason === "empty") {
        alert("There are no signs in the playlist.");
      }
    } catch (e) {
      console.error(`${path}:`, e);
      const fallback = getStepTarget(direction);
      if (fallback) {
        await playSign(fallback);
        return;
      }
      alert(`Failed to move ${path}.`);
    }
  };

  const deleteSign = async (sign) => {
    if (!window.confirm(`Delete sign "${sign.name}"?`)) return;
    await fetch(`/api/displays/${displayId}/signs/${sign.id}`, { method: "DELETE" });
    if (activeSignId === sign.id) {
      const next = playlist.find(s => s.id !== sign.id);
      if (next) openEditorForSign(next.id);
      else setActiveSignId(null);
    }
    if (activeIdHighlight === sign.id) setActiveIdHighlight(null);
  };

  // ✅ single-click clear (no confirm)
  const clearDisplay = async () => {
    try {
      await fetch(`/api/displays/${displayId}/clear`, { method: "POST" });
      setActiveIdHighlight(null);
      setLocalAutomationCycle(null);
    } catch (e) {
      console.error("clearDisplay:", e);
      alert("Failed to clear display.");
    }
  };

  const testLed = async () => {
    const text = prompt("LED test message:", "SIGNUP → LED TEST");
    if (text === null) return;
    try {
      await fetch(`/api/displays/${displayId}/led/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });
    } catch (e) {
      console.error("testLed:", e);
      alert("Failed to send LED test.");
    }
  };

  const saveDisplaySettings = async (nextAutomationMode = automationMode, closePanel = true) => {
    const type = (displayType || "browser").trim();
    const endpoint = (ledEndpoint || "").trim();

    if (type === "led" && !endpoint) {
      alert("LED endpoint is required when Display Type is LED.");
      return;
    }

    try {
      const r = await fetch(`/api/displays/${displayId}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          endpoint: type === "led" ? endpoint : "",
          config: {
            ...ledDefaults,
            automationMode: nextAutomationMode,
            defaultSignTimeSec: parseHmsToSec(defaultSignTimeHms, 20)
          }
        })
      });
      if (!r.ok) throw new Error(await r.text());

      const data = await refreshDisplay();
      if (nextAutomationMode !== "auto") {
        setLocalAutomationCycle(null);
      } else if (data?.activeSignId) {
        syncLocalAutomationCycle(data.activeSignId);
      }

      if (closePanel) setLedSettingsOpen(false);
    } catch (e) {
      console.error("saveDisplaySettings:", e);
      alert("Failed to save display settings.");
    }
  };

  const toggleAutomation = async () => {
    const nextMode = automationModeSaved === "auto" ? "manual" : "auto";
    await saveDisplaySettings(nextMode, false);
  };

  const closePicker = () => {
    setPickerMode("");
    setPickerSearch("");
  };

  const openVariablePicker = async () => {
    setPickerMode("variable");
    setPickerSearch("");
    if (!variablesList.length && !variablesLoading) {
      loadVariablesList().catch(() => {});
    }
  };

  const openIconPicker = async () => {
    setPickerMode("icon");
    setPickerSearch("");
    if (!ledAssets.length) {
      loadLedAssets().catch(() => {});
    }
  };

  const insertTokenAtCursor = (token) => {
    const input = messageRef.current;
    const value = String(message || "");
    const insertion = String(token || "");
    const start = input && Number.isFinite(input.selectionStart) ? input.selectionStart : value.length;
    const end = input && Number.isFinite(input.selectionEnd) ? input.selectionEnd : value.length;
    const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
    setMessage(next);
    closePicker();
    requestAnimationFrame(() => {
      if (!messageRef.current) return;
      messageRef.current.focus();
      const caret = start + insertion.length;
      try {
        messageRef.current.setSelectionRange(caret, caret);
      } catch {}
    });
  };

  if (!display) {
    return <div className="su-page"><div className="su-container">Loading…</div></div>;
  }
  const effectiveLed = displayType === "led" ? { ...ledDefaults, ...ledOverrides } : {};
  const activeVisualSignId = automationStatus?.activeSignId || activeIdHighlight || localAutomationCycle?.signId || null;
  const localDueAt = localAutomationCycle ? localAutomationCycle.startedAt + localAutomationCycle.durationMs : null;
  const totalMs = Math.max(
    0,
    Number(automationStatus?.durationMs)
      || Number(localAutomationCycle?.durationMs)
      || (automationStatus?.secondsRemaining != null ? Number(automationStatus.secondsRemaining) * 1000 : 0)
  );
  const remainingMs = automationStatus?.dueAt
    ? Math.max(0, Math.floor(automationStatus.dueAt - automationTick))
    : localDueAt
      ? Math.max(0, Math.floor(localDueAt - automationTick))
      : 0;
  const countdownSec = (automationStatus?.dueAt || localDueAt) ? Math.ceil(remainingMs / 1000) : null;
  const progressPct = totalMs > 0 ? Math.max(0, Math.min(100, ((totalMs - remainingMs) / totalMs) * 100)) : 0;
  const automationReasonLabels = {
    "auto-advance": "Auto-advancing through the playlist.",
    "auto-start": "Started from the top of the playlist.",
    "auto-resume": "Resumed the current sign timer.",
    "manual-play": "Timer restarted from Play.",
    "manual-next": "Timer restarted from Next.",
    "manual-prev": "Timer restarted from Prev.",
    "active-sign-updated": "Timer restarted after updating the active sign.",
    "awaiting-led-complete": "Waiting for LED scroll complete.",
    idle: "Auto is on but waiting to run.",
    manual: "Waiting for user control...",
  };
  const automationModeSaved = automationStatus?.mode || automationMode || "manual";
  const automationRunning = automationModeSaved === "auto" && ((remainingMs > 0 && !!activeVisualSignId) || !!automationStatus?.running);
  const automationDetail = automationReasonLabels[automationStatus?.reason] || "";
  const showAdvanceAfterScroll = (effectiveLed.effect || "static") === "scroll";
  const countdownDisplay = automationRunning ? formatCountdownMs(remainingMs) : "00:00:00";
  const pickerQuery = pickerSearch.trim().toLowerCase();
  const filteredVariables = variablesList.filter((row) => {
    if (!pickerQuery) return true;
    return [row.key, row.label, row.description].some((part) =>
      String(part || "").toLowerCase().includes(pickerQuery)
    );
  });
  const filteredAssets = ledAssets.filter((asset) => {
    if (!pickerQuery) return true;
    return String(asset.name || "").toLowerCase().includes(pickerQuery);
  });

  const handleAddEnter = (e) => {
    if (e.key === "Enter") { e.preventDefault(); addSign(); }
  };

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
          <div className="su-toolbar" style={{ alignItems: "center" }}>
            <Link
              className="su-btn su-btn-blue"
              to={`/display/${display.id}`}
              style={{ padding: "8px 10px", fontSize: 13, borderRadius: 8, justifyContent: "center" }}
            >
              Open Display
            </Link>
            <Link
              className="su-btn-ghost"
              to="/"
              style={{ justifyContent: "center" }}
            >
              Back to Dashboard
            </Link>
            <button
              className="su-iconbtn"
              aria-label="Open settings"
              onClick={()=>setOpenSettings(true)}
              title="Settings"
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                border: "1px solid rgba(148,163,184,0.22)",
                background: "rgba(15,23,42,0.88)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 10px 20px rgba(2,6,23,0.28)",
              }}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M10.4 2.6h3.2l.55 2.16c.53.15 1.03.36 1.5.62l1.94-1.11 2.27 2.27-1.11 1.94c.26.47.47.97.62 1.5l2.16.55v3.2l-2.16.55a7.8 7.8 0 0 1-.62 1.5l1.11 1.94-2.27 2.27-1.94-1.11c-.47.26-.97.47-1.5.62l-.55 2.16h-3.2l-.55-2.16a7.8 7.8 0 0 1-1.5-.62l-1.94 1.11-2.27-2.27 1.11-1.94a7.8 7.8 0 0 1-.62-1.5l-2.16-.55v-3.2l2.16-.55c.15-.53.36-1.03.62-1.5L4.2 6.54l2.27-2.27 1.94 1.11c.47-.26.97-.47 1.5-.62l.49-2.16Zm1.6 5.65a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z" />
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

          <button
            className="su-btn"
            onClick={addSign}
            style={{ padding: "8px 10px", fontSize: 13, borderRadius: 8, justifyContent: "center" }}
          >
            Add to Playlist
          </button>
          <div style={{ flex: 1 }} />
          <button
            className="su-btn-ghost"
            onClick={() => setLedSettingsOpen(v => !v)}
            style={{ justifyContent: "center" }}
          >
            Display Settings
          </button>
        </div>

        <div className="su-controls-row" style={{ alignItems: "stretch" }}>
          <div
            style={{
              minWidth: 320,
              flex: "1 1 340px",
              background: "rgba(2,6,23,0.72)",
              border: "1px solid var(--panel-border)",
              borderRadius: 16,
              padding: 14,
              display: "flex",
              flexDirection: "column",
              gap: 6,
              boxShadow: "var(--shadow-strong)",
            }}
          >
            <div className="su-row" style={{ alignItems: "flex-start", justifyContent: "space-between" }}>
              <div style={{ paddingTop: 2, display: "flex", flexDirection: "column", lineHeight: 1.15 }}>
                <div>
                  <div className="su-label" style={{ marginRight: 0, marginBottom: 2 }}>Automation</div>
                  <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.1 }}>{automationRunning ? "Running" : automationModeSaved === "auto" ? "Ready" : "Stopped"}</div>
                </div>
                {automationDetail && <div className="su-card-meta" style={{ lineHeight: 1.15, transform: "translateY(39px)" }}>{automationDetail}</div>}
              </div>
              <div className="su-row" style={{ gap: 10, alignItems: "center", flexWrap: "nowrap" }}>
                <div
                  style={{
                    fontVariantNumeric: "tabular-nums",
                    fontWeight: 800,
                    fontSize: 24,
                    lineHeight: 1,
                    minWidth: 96,
                    textAlign: "right",
                  }}
                >
                  {countdownDisplay}
                </div>
                <button
                  className="su-btn"
                  onClick={toggleAutomation}
                  style={{
                    width: 208,
                    minWidth: 208,
                    minHeight: 60,
                    fontSize: 16,
                    borderRadius: 14,
                    background: automationModeSaved === "auto"
                      ? "linear-gradient(180deg, #ef4444, #b91c1c)"
                      : "linear-gradient(180deg, var(--brand), var(--brand-2))",
                    color: automationModeSaved === "auto" ? "#fff1f2" : "#041014",
                    boxShadow: automationModeSaved === "auto"
                      ? "0 10px 22px rgba(239,68,68,0.24)"
                      : "var(--shadow-brand)",
                  }}
                >
                  {automationModeSaved === "auto" ? <StopGlyph /> : <PlayGlyph />}
                  {automationModeSaved === "auto" ? "Stop" : "Start"}
                </button>
              </div>
            </div>

            <div
              style={{
                marginTop: 0,
                display: "flex",
                alignItems: "flex-end",
                gap: 10,
              }}
            >
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 10,
                  transform: "translateY(0px)",
                  borderRadius: 999,
                  background: "rgba(148,163,184,0.18)",
                  overflow: "hidden",
                  border: "1px solid rgba(148,163,184,0.18)",
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: "100%",
                    borderRadius: 999,
                    background: automationModeSaved === "auto"
                      ? "linear-gradient(90deg, #22c55e, #3b82f6)"
                      : "linear-gradient(90deg, #64748b, #475569)",
                    transition: "width 50ms linear",
                  }}
                />
              </div>
              <div style={{ width: 208, display: "flex", gap: 10 }}>
                <button
                  className="su-btn-ghost"
                  onClick={() => stepPlaylist("prev")}
                  disabled={playlist.length === 0}
                  style={{ minHeight: 46, minWidth: 0, flex: 1, fontSize: 15, borderRadius: 14, justifyContent: "center" }}
                >
                  <PrevGlyph />
                  Prev
                </button>
                <button
                  className="su-btn-ghost"
                  onClick={() => stepPlaylist("next")}
                  disabled={playlist.length === 0}
                  style={{ minHeight: 46, minWidth: 0, flex: 1, fontSize: 15, borderRadius: 14, justifyContent: "center" }}
                >
                  Next
                  <NextGlyph />
                </button>
              </div>
            </div>
          </div>

          {displayType === "led" && (
            <>
              <button className="su-btn" onClick={testLed} style={{ minHeight: 54, borderRadius: 14 }}>Test LED</button>
              <button className="su-btn-ghost" onClick={clearDisplay} style={{ minHeight: 54, borderRadius: 14 }}>Clear Display</button>
            </>
          )}
        </div>

        {ledSettingsOpen && (
          <div className="su-card" style={{ marginBottom: 10 }}>
            <div className="su-card-name">Display Settings</div>

            <div className="su-controls-row" style={{ marginTop: 8 }}>
              <div className="su-group">
                <span className="su-label">Display Type</span>
                <select
                  className="su-input"
                  value={displayType}
                  onChange={(e) => setDisplayType(e.target.value)}
                >
                  <option value="browser">browser</option>
                  <option value="led">led</option>
                </select>
              </div>

              <div className="su-group" style={{ flex: 1 }}>
                <span className="su-label">LED Endpoint</span>
                <input
                  className="su-input"
                  value={ledEndpoint}
                  onChange={(e) => setLedEndpoint(e.target.value)}
                  placeholder="http://ledpi.local:7000"
                  disabled={displayType !== "led"}
                />
              </div>
            </div>

            <div className="su-controls-row" style={{ marginTop: 8 }}>
              <div className="su-group">
                <span className="su-label">Default Sign Time</span>
                <input
                  className="su-input"
                  value={defaultSignTimeHms}
                  onChange={(e) => setDefaultSignTimeHms(e.target.value)}
                  onBlur={() => setDefaultSignTimeHms(secToHms(parseHmsToSec(defaultSignTimeHms, 20)))}
                  placeholder="00:00:20"
                  style={{ width: 140 }}
                />
              </div>
            </div>

            {displayType === "led" && (
              <div className="su-controls-row" style={{ marginTop: 8 }}>
                <div className="su-group">
                  <span className="su-label">Default Effect</span>
                  <select
                    className="su-input"
                    value={ledDefaults.effect || "static"}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, effect: e.target.value }))}
                  >
                    <option value="static">static</option>
                    <option value="scroll">scroll</option>
                    <option value="blink">blink</option>
                  </select>
                </div>

                <div className="su-group">
                  <span className="su-label">Default LED Color</span>
                  <input
                    className="su-color"
                    type="color"
                    value={ledDefaults.color || "#ffffff"}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, color: e.target.value }))}
                  />
                </div>

                <div className="su-group">
                  <span className="su-label">Default LED BG</span>
                  <input
                    className="su-color"
                    type="color"
                    value={ledDefaults.bgColor || "#000000"}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, bgColor: e.target.value }))}
                  />
                </div>

                <div className="su-group">
                  <span className="su-label">scrollMs</span>
                  <input
                    className="su-input"
                    type="number"
                    value={ledDefaults.scrollMs ?? 35}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, scrollMs: parseInt(e.target.value || "35", 10) }))}
                    style={{ width: 120 }}
                  />
                </div>

                <div className="su-group">
                  <span className="su-label">blinkMs</span>
                  <input
                    className="su-input"
                    type="number"
                    value={ledDefaults.blinkMs ?? 450}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, blinkMs: parseInt(e.target.value || "450", 10) }))}
                    style={{ width: 120 }}
                  />
                </div>

                <div className="su-group">
                  <span className="su-label">yOffset</span>
                  <input
                    className="su-input"
                    type="number"
                    value={ledDefaults.yOffset ?? 0}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, yOffset: parseInt(e.target.value || "0", 10) }))}
                    style={{ width: 120 }}
                  />
                </div>

                <div className="su-group">
                  <span className="su-label">Default Size</span>
                  <select
                    className="su-input"
                    value={ledDefaults.fontSize || "md"}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, fontSize: e.target.value }))}
                  >
                    <option value="xs">xs</option>
                    <option value="sm">sm</option>
                    <option value="md">md</option>
                    <option value="lg">lg</option>
                    <option value="xl">xl</option>
                  </select>
                </div>

                <div className="su-group">
                  <span className="su-label">Default Weight</span>
                  <select
                    className="su-input"
                    value={ledDefaults.fontWeight || "normal"}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, fontWeight: e.target.value }))}
                  >
                    <option value="normal">normal</option>
                    <option value="bold">bold</option>
                  </select>
                </div>

                <div className="su-group">
                  <span className="su-label">Default Align</span>
                  <select
                    className="su-input"
                    value={ledDefaults.align || "left"}
                    onChange={(e) => setLedDefaults((d) => ({ ...d, align: e.target.value }))}
                  >
                    <option value="left">left</option>
                    <option value="center">center</option>
                  </select>
                </div>
              </div>
            )}

            <div className="su-actions" style={{ marginTop: 10 }}>
              <button className="su-btn su-btn-blue" onClick={() => saveDisplaySettings()}>Save Display Settings</button>
              <button className="su-btn-ghost" onClick={() => setLedSettingsOpen(false)}>Close</button>
            </div>
          </div>
        )}

        {/* Playlist */}
        <div className="su-card" style={{ marginBottom: 10 }}>
          <div className="su-card-name">Playlist</div>
          {playlist.length === 0 && <div className="su-card-meta">No signs yet. Add one above.</div>}
          {playlist.map((s, idx) => {
            const isActive = s.id === activeIdHighlight;
            const isEditing = editorOpen && s.id === activeSignId;
            return (
              <div
                key={s.id}
                className="su-row"
                draggable
                onDragStart={onDragStart(idx)}
                onDragOver={onDragOver(idx)}
                onDragEnd={onDragEnd}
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
                  <button
                    className="su-btn-ghost"
                    onClick={() => openEditorForSign(s.id)}
                    style={isEditing ? {
                      background: "linear-gradient(180deg, #facc15, #eab308)",
                      color: "#1f2937",
                      borderColor: "#ca8a04",
                      boxShadow: "0 10px 22px rgba(250,204,21,0.22)",
                    } : undefined}
                  >
                    Edit
                  </button>
                  <button
                    className="su-btn-ghost"
                    style={{ borderColor:"#7f1d1d", color:"#fecaca" }}
                    onClick={() => deleteSign(s)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Editor */}
        {activeSignId ? (
          editorOpen ? (
          <div className="su-card" style={{ marginBottom: 10 }}>
            <div
              className="su-row"
              style={{ alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}
            >
              <div className="su-card-name" style={{ marginBottom: 0, fontSize: 26, lineHeight: 1.1 }}>
                Edit Sign: {(playlist.find(s=>s.id===activeSignId)||{}).name}
              </div>
              <div className="su-row" style={{ gap: 8, marginBottom: 0 }}>
                <Link
                  className="su-btn-ghost"
                  to="/?modal=variables"
                  title="Open variables in dashboard"
                  style={{ minHeight: 42, borderRadius: 12, padding: "0 12px", justifyContent: "center" }}
                >
                  Variables
                </Link>
                <Link
                  className="su-btn-ghost"
                  to="/?modal=assets"
                  title="Open assets in dashboard"
                  style={{ minHeight: 42, borderRadius: 12, padding: "0 12px", justifyContent: "center" }}
                >
                  Assets
                </Link>
                <button
                  className="su-btn-ghost"
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  aria-label="Close sign editor"
                  title="Close sign editor"
                  style={{
                    minWidth: 42,
                    minHeight: 42,
                    width: 42,
                    padding: 0,
                    borderRadius: 12,
                    fontSize: 22,
                    lineHeight: 1,
                    justifyContent: "center",
                  }}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="su-controls-row">
              <div className="su-group">
                <span className="su-label">Text Color:</span>
                <input className="su-color" type="color" value={textColor} onChange={(e)=>setTextColor(e.target.value)}/>
              </div>
              <div className="su-group">
                <span className="su-label">Background:</span>
                <input className="su-color" type="color" value={bgColor} onChange={(e)=>setBgColor(e.target.value)}/>
              </div>
              {displayType === "browser" && (
                <div className="su-group">
                  <span className="su-label">Font:</span>
                  <select className="su-select" value={fontFamily} onChange={(e)=>setFontFamily(e.target.value)}>
                    {fontFamilies.map((f)=> <option key={f} value={f}>{f}</option>)}
                  </select>
                </div>
              )}
              <div className="su-group" style={{ minWidth: 260 }}>
                <span className="su-label">&nbsp;</span>
                <label className="su-card-meta" style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6 }}>
                  <input
                    type="checkbox"
                    checked={useCustomRuntime}
                    onChange={(e) => setUseCustomRuntime(e.target.checked)}
                  />
                  <span style={{ fontWeight: 700 }}>Custom Runtime</span>
                  <input
                    className="su-input"
                    value={customRuntimeHms}
                    onChange={(e) => setCustomRuntimeHms(e.target.value)}
                    onBlur={() => setCustomRuntimeHms(secToHms(parseHmsToSec(customRuntimeHms, 20)))}
                    placeholder="00:00:20"
                    disabled={!useCustomRuntime}
                    style={{ width: 140, opacity: useCustomRuntime ? 1 : 0.5 }}
                  />
                </label>
              </div>
            </div>

            {displayType === "led" && activeSignId && (
  <div className="su-card" style={{ marginBottom: 10 }}>

    {/* Header row */}
    <div
      className="su-row"
      style={{
        justifyContent: "space-between",
        alignItems: "center",
        cursor: "pointer",
      }}
      onClick={() => setLedOverridesOpen((v) => !v)}
    >
      <div>
        <div className="su-card-name">LED Overrides for This Sign</div>
        <div className="su-card-meta">
          Optional per-sign LED settings (display defaults are used when unset)
        </div>
      </div>

      <button
        className="su-btn-ghost"
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setLedOverridesOpen((v) => !v);
        }}
        aria-expanded={ledOverridesOpen}
      >
        {ledOverridesOpen ? "Hide" : "Show"}
      </button>
    </div>

    {/* Collapsible content */}
    {ledOverridesOpen && (
      <div style={{ marginTop: 10 }}>

        <div className="su-controls-row">
          <div className="su-group">
            <span className="su-label">Effect</span>
            <select
              className="su-input"
              value={effectiveLed.effect || "static"}
              onChange={(e) =>
                setLedOverrides((o) => ({
                  ...o,
                  effect: e.target.value,
                  ...(e.target.value === "scroll" ? {} : { advanceAfterScroll: false }),
                }))
              }
            >
              <option value="static">static</option>
              <option value="scroll">scroll</option>
              <option value="blink">blink</option>
            </select>
          </div>

          {showAdvanceAfterScroll && (
            <div className="su-group" style={{ minWidth: 260 }}>
              <span className="su-label">&nbsp;</span>
              <label className="su-card-meta" style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6 }}>
                <input
                  type="checkbox"
                  checked={!!effectiveLed.advanceAfterScroll}
                  onChange={(e) =>
                    setLedOverrides((o) => ({ ...o, advanceAfterScroll: e.target.checked }))
                  }
                />
                <span style={{ fontWeight: 700 }}>Advance Playlist After Scroll</span>
              </label>
            </div>
          )}

          <div className="su-group">
            <span className="su-label">LED Text</span>
            <input
              className="su-color"
              type="color"
              value={effectiveLed.color || "#ffffff"}
              onChange={(e) =>
                setLedOverrides((o) => ({ ...o, color: e.target.value }))
              }
            />
          </div>

          <div className="su-group">
            <span className="su-label">LED Background</span>
            <input
              className="su-color"
              type="color"
              value={effectiveLed.bgColor || "#000000"}
              onChange={(e) =>
                setLedOverrides((o) => ({ ...o, bgColor: e.target.value }))
              }
            />
          </div>

          <div className="su-group">
            <span className="su-label">scrollMs</span>
            <input
              className="su-input"
              type="number"
              style={{ width: 120 }}
              value={effectiveLed.scrollMs ?? 35}
              onChange={(e) =>
                setLedOverrides((o) => ({
                  ...o,
                  scrollMs: parseInt(e.target.value || "35", 10),
                }))
              }
            />
          </div>

          <div className="su-group">
            <span className="su-label">blinkMs</span>
            <input
              className="su-input"
              type="number"
              style={{ width: 120 }}
              value={effectiveLed.blinkMs ?? 450}
              onChange={(e) =>
                setLedOverrides((o) => ({
                  ...o,
                  blinkMs: parseInt(e.target.value || "450", 10),
                }))
              }
            />
          </div>

          <div className="su-group">
            <span className="su-label">yOffset</span>
            <input
              className="su-input"
              type="number"
              style={{ width: 120 }}
              value={effectiveLed.yOffset ?? 0}
              onChange={(e) =>
                setLedOverrides((o) => ({
                  ...o,
                  yOffset: parseInt(e.target.value || "0", 10),
                }))
              }
            />
          </div>

<div className="su-group">
  <span className="su-label">Content Mode</span>
  <select
    className="su-input"
    value={effectiveLed.contentMode || "text"}
    onChange={(e) =>
      setLedOverrides((o) => ({
        ...o,
        contentMode: e.target.value,
        ...(e.target.value === "text"
          ? { assetId: "", iconAlign: "center", textPosition: "right" }
          : {}),
      }))
    }
  >
    <option value="text">text</option>
    <option value="icon">icon</option>
    <option value="icon_text">icon + text</option>
  </select>
</div>

<div className="su-group" style={{ minWidth: 280 }}>
  <span className="su-label">Inline Icon Tokens</span>
  <div className="su-card-meta" style={{ marginTop: 7 }}>
    Use <code>[[icon:Asset Name]]</code> in the message for inline LED icons, including scrolls.
  </div>
</div>

{(effectiveLed.contentMode || "text") !== "text" && (
  <>
    <div className="su-group" style={{ minWidth: 220 }}>
      <span className="su-label">Icon</span>
      <select
        className="su-input"
        value={effectiveLed.assetId || ""}
        onChange={(e) =>
          setLedOverrides((o) => ({ ...o, assetId: e.target.value }))
        }
      >
        <option value="">Select asset…</option>
        {ledAssets.map((asset) => (
          <option key={asset.id} value={asset.id}>
            {asset.name} ({asset.width}x{asset.height})
          </option>
        ))}
      </select>
    </div>

    <div className="su-group">
      <span className="su-label">Icon Align</span>
      <select
        className="su-input"
        value={effectiveLed.iconAlign || "center"}
        onChange={(e) =>
          setLedOverrides((o) => ({ ...o, iconAlign: e.target.value }))
        }
      >
        <option value="left">left</option>
        <option value="center">center</option>
        <option value="right">right</option>
      </select>
    </div>
  </>
)}

<div className="su-group">
  <span className="su-label">Font Size</span>
  <select
    className="su-input"
    value={effectiveLed.fontSize || "md"}
    onChange={(e) =>
      setLedOverrides((o) => ({ ...o, fontSize: e.target.value }))
    }
  >
    <option value="xs">xs</option>
    <option value="sm">sm</option>
    <option value="md">md</option>
    <option value="lg">lg</option>
    <option value="xl">xl</option>
  </select>
</div>

<div className="su-group">
  <span className="su-label">Weight</span>
  <select
    className="su-input"
    value={effectiveLed.fontWeight || "normal"}
    onChange={(e) =>
      setLedOverrides((o) => ({ ...o, fontWeight: e.target.value }))
    }
  >
    <option value="normal">normal</option>
    <option value="bold">bold</option>
  </select>
</div>

<div className="su-group">
  <span className="su-label">Align</span>
  <select
    className="su-input"
    value={effectiveLed.align || "left"}
    onChange={(e) =>
      setLedOverrides((o) => ({ ...o, align: e.target.value }))
    }
  >
    <option value="left">left</option>
    <option value="center">center</option>
  </select>
</div>

<div className="su-group">
  <span className="su-label">Lines</span>
  <select
    className="su-input"
    value={effectiveLed.multiline || "wrap"}
    onChange={(e) =>
      setLedOverrides((o) => ({ ...o, multiline: e.target.value }))
    }
  >
    <option value="wrap">wrap</option>
    <option value="truncate">truncate</option>
    <option value="newline">newline</option>
  </select>
</div>

<div className="su-group">
  <span className="su-label">Max Lines</span>
  <input
    className="su-input"
    type="number"
    style={{ width: 120 }}
    value={effectiveLed.maxLines ?? 2}
    min={1}
    max={8}
    onChange={(e) =>
      setLedOverrides((o) => ({
        ...o,
        maxLines: parseInt(e.target.value || "2", 10),
      }))
    }
  />
</div>


          <button
            className="su-btn-ghost"
            type="button"
            onClick={() => setLedOverrides({})}
            title="Remove all per-sign LED overrides"
          >
            Reset overrides
          </button>
        </div>
      </div>
    )}
  </div>
)}

            <Boundary>
              <div className="su-card" style={{ marginBottom: 10, padding: 14 }}>
                {displayType === "led" && (
                  <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                    <div className="su-row" style={{ gap: 8 }}>
                      <button className="su-btn-ghost" type="button" onClick={openVariablePicker}>
                        Insert Variable
                      </button>
                      <button className="su-btn-ghost" type="button" onClick={openIconPicker}>
                        Insert Icon
                      </button>
                    </div>
                    <div className="su-card-meta">
                      Variables use {"{{name}}"} | Icons use {"[[icon:Asset Name]]"}
                    </div>
                  </div>
                )}
                <textarea
                  ref={messageRef}
                  className="su-input"
                  style={{ width: "100%", minHeight: 220, resize: "vertical", lineHeight: 1.35, padding: 14, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  spellCheck={false}
                  placeholder={displayType === "led" ? "Type sign text. Use tokens for variables or icons." : "Type sign text."}
                />
              </div>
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
          </div>
          ) : null
        ) : (
          <div className="su-card-meta">Select a sign in the playlist to edit.</div>
        )}

        {pickerMode && (
          <div
            onClick={closePicker}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(2,6,23,0.72)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 1200,
              padding: 20,
            }}
          >
            <div
              className="su-card"
              onClick={(e) => e.stopPropagation()}
              style={{ width: "min(720px, 100%)", maxHeight: "80vh", display: "flex", flexDirection: "column" }}
            >
              <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div className="su-card-name" style={{ marginBottom: 0 }}>
                  {pickerMode === "variable" ? "Insert Variable" : "Insert Icon"}
                </div>
                <button className="su-btn-ghost" type="button" onClick={closePicker}>Close</button>
              </div>
              <input
                className="su-input"
                autoFocus
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder={pickerMode === "variable" ? "Search variables…" : "Search assets…"}
                style={{ marginBottom: 12 }}
              />
              <div style={{ overflowY: "auto", display: "grid", gap: 8 }}>
                {pickerMode === "variable" ? (
                  variablesLoading ? (
                    <div className="su-card-meta">Loading variables…</div>
                  ) : filteredVariables.length ? (
                    filteredVariables.map((row) => (
                      <button
                        key={row.key}
                        className="su-btn-ghost"
                        type="button"
                        onClick={() => insertTokenAtCursor(`{{${row.key}}}`)}
                        style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, textAlign: "left", padding: 12 }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700 }}>{row.label || row.key}</div>
                          {row.label && row.label !== row.key ? (
                            <div className="su-card-meta">{row.key}</div>
                          ) : null}
                          {row.description ? (
                            <div className="su-card-meta" style={{ marginTop: 4 }}>{row.description}</div>
                          ) : null}
                        </div>
                        <div className="su-card-meta" style={{ whiteSpace: "nowrap" }}>{`{{${row.key}}}`}</div>
                      </button>
                    ))
                  ) : (
                    <div className="su-card-meta">No matching variables.</div>
                  )
                ) : filteredAssets.length ? (
                  filteredAssets.map((asset) => (
                    <button
                      key={asset.id}
                      className="su-btn-ghost"
                      type="button"
                      onClick={() => insertTokenAtCursor(`[[icon:${asset.name}]]`)}
                      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, textAlign: "left", padding: 12 }}
                    >
                      <div className="su-row" style={{ gap: 12, alignItems: "center", minWidth: 0, flexWrap: "nowrap" }}>
                        {asset.url ? (
                          <img
                            src={asset.url}
                            alt={asset.name}
                            style={{ width: 28, height: 28, objectFit: "contain", imageRendering: "pixelated", borderRadius: 6, background: "rgba(15,23,42,0.8)", flexShrink: 0 }}
                          />
                        ) : null}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700 }}>{asset.name}</div>
                          <div className="su-card-meta">{asset.width}x{asset.height}</div>
                        </div>
                      </div>
                      <div className="su-card-meta" style={{ whiteSpace: "nowrap" }}>{`[[icon:${asset.name}]]`}</div>
                    </button>
                  ))
                ) : (
                  <div className="su-card-meta">No matching assets.</div>
                )}
              </div>
            </div>
          </div>
        )}

        <SettingsDialog
          open={openSettings}
          onClose={()=>setOpenSettings(false)}
          hideSearch={hideSearch}
          onToggleHideSearch={toggleHideSearch}
          followPlay={followPlay}
          onToggleFollowPlay={toggleFollowPlay}
          cursorHide={cursorHide}
          cursorSecs={cursorSecs}
          onToggleCursorHide={toggleCursorHide}
          onChangeCursorSecs={changeCursorSecs}
          onAfterRestore={() => window.location.reload()}
        />
      </div>
    </div>
  );
}
