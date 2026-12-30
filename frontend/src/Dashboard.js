import SourceDefinitionImport from "./SourceDefinitionImport";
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

export function Dashboard() {
  const [displays, setDisplays] = useState({});
  const [order, setOrder] = useState([]);
  const [activeSignMap, setActiveSignMap] = useState({});
  const [automationMap, setAutomationMap] = useState({});
  const [newName, setNewName] = useState("");

  // Settings state
  const [hideSearch, setHideSearch] = useState(() => lsBool("su_hide_search", true));
  const [followPlay, setFollowPlay] = useState(() => lsBool("su_follow_play", true));
  const [cursorHide, setCursorHide] = useState(() => lsBool("su_cursor_hide_enabled", true));
  const [cursorSecs, setCursorSecs] = useState(() => {
    const v = parseInt(localStorage.getItem("su_cursor_hide_secs") || "3", 10);
    return isFinite(v) ? Math.max(1, Math.min(99, v)) : 3;
  });

  const [openSettings, setOpenSettings] = useState(false);
  const [query, setQuery] = useState("");
  const [variablesOpen, setVariablesOpen] = useState(false);
  const [variablesTab, setVariablesTab] = useState("variables");
  const [variables, setVariables] = useState([]);
  const [variablesLoading, setVariablesLoading] = useState(false);
  const [variablesSaving, setVariablesSaving] = useState(false);
  const [newVariableKey, setNewVariableKey] = useState("");
  const [newVariableValue, setNewVariableValue] = useState("");
  const [variablesMsg, setVariablesMsg] = useState("");
  const [confirmDeleteVariableKey, setConfirmDeleteVariableKey] = useState("");
  const [countdownSources, setCountdownSources] = useState([]);
  const [sources, setSources] = useState([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesMsg, setSourcesMsg] = useState("");
  const [confirmDeleteSourceId, setConfirmDeleteSourceId] = useState("");
  const [showAdvancedSources, setShowAdvancedSources] = useState(false);
  const [expandedSourceId, setExpandedSourceId] = useState("");
  const [sourcePresetType, setSourcePresetType] = useState("");
  const [weatherPreset, setWeatherPreset] = useState({
    name: "Weather",
    location: "",
    intervalSec: 300,
    prefix: "weather",
    unit: "fahrenheit",
  });
  const [timePreset, setTimePreset] = useState({
    name: "Clock",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York",
    intervalSec: 1,
    format: "HH:mm:ss",
    variableKey: "clock_now",
  });
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [assets, setAssets] = useState([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsMsg, setAssetsMsg] = useState("");
  const [assetUploadName, setAssetUploadName] = useState("");
  const [assetFile, setAssetFile] = useState(null);
  const [confirmDeleteAssetId, setConfirmDeleteAssetId] = useState("");

  // Splash
  const [showSplash, setShowSplash] = useState(false);
  const [splashHiding, setSplashHiding] = useState(false);
  const [splashSrc, setSplashSrc] = useState("/splash.png");
  const splashTimers = useRef({ t1: null, t2: null });

  const socketRef = useRef(null);

  useEffect(() => { document.title = "SignUP Dashboard"; }, []);

  // Settings sync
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

  // Splash lifecycle (2s in / 3s hold / 1s out)
  useEffect(() => {
    if (!sessionStorage.getItem("su_splash_shown")) {
      sessionStorage.setItem("su_splash_shown", "1");
      setShowSplash(true);
      setSplashHiding(false);
      splashTimers.current.t1 = setTimeout(() => setSplashHiding(true), 5000);
      splashTimers.current.t2 = setTimeout(() => setShowSplash(false), 6000);
    }
    return () => {
      clearTimeout(splashTimers.current.t1);
      clearTimeout(splashTimers.current.t2);
    };
  }, []);

  const resetSplashNow = () => {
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
        fetch(`/api/displays/${payload.displayId}/automation`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data) setAutomationMap((m) => ({ ...m, [payload.displayId]: data }));
          })
          .catch(() => {});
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

  const loadAutomationStates = async (ids) => {
    const next = {};
    const pairs = await Promise.all(
      (ids || []).map(async (id) => {
        try {
          const r = await fetch(`/api/displays/${id}/automation`);
          if (!r.ok) return [id, null];
          const data = await r.json();
          return [id, data || null];
        } catch {
          return [id, null];
        }
      })
    );
    for (const [id, data] of pairs) next[id] = data;
    setAutomationMap(next);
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

        loadAutomationStates(idsSortedByOrder).catch((e) => console.error("loadAutomationStates failed:", e));
      })
      .catch((e) => console.error("fetchDisplays failed:", e));
  };

  const loadVariables = async () => {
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
      setVariables(next);
      setConfirmDeleteVariableKey("");
    } catch (e) {
      console.error("load variables:", e);
    } finally {
      setVariablesLoading(false);
    }
  };

  const loadSources = async () => {
    setSourcesLoading(true);
    try {
      const r = await fetch("/api/variable-sources");
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      const next = Array.isArray(data.sources)
        ? data.sources.map((source) => ({
            ...source,
            mappings: Array.isArray(source.mappings) ? source.mappings : (() => {
              try {
                const parsed = JSON.parse(source.mappingsJson || "[]");
                return Array.isArray(parsed) ? parsed : [];
              } catch {
                return [];
              }
            })(),
            config: source.config && typeof source.config === "object" ? source.config : {},
            lastKeys: Array.isArray(source.lastKeys) ? source.lastKeys : [],
          }))
        : [];
      setSources(next);
      setCountdownSources(data.countdowns || []);
      setConfirmDeleteSourceId("");
    } catch (e) {
      console.error("load sources:", e);
    } finally {
      setSourcesLoading(false);
    }
  };

  const loadAssets = async () => {
    setAssetsLoading(true);
    try {
      const r = await fetch("/api/led-assets");
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      setAssets(Array.isArray(data.assets) ? data.assets : []);
      setConfirmDeleteAssetId("");
    } catch (e) {
      console.error("load assets:", e);
      setAssetsMsg("Load failed");
    } finally {
      setAssetsLoading(false);
    }
  };

  const openVariablesModal = (tab = "variables") => {
    setVariablesTab(tab);
    setVariablesOpen(true);
    setVariablesMsg("");
    setSourcesMsg("");
    loadVariables();
    loadSources();
  };

  const openAssetsModal = () => {
    setAssetsOpen(true);
    setAssetsMsg("");
    loadAssets();
  };

  const updateVariableRow = (idx, field, value) => {
    setConfirmDeleteVariableKey("");
    setVariables((rows) => rows.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const saveVariables = async () => {
    const items = [];
    variables.forEach((row) => {
      const key = String(row.key || "").trim();
      if (!/^[A-Za-z0-9_.-]+$/.test(key)) return;
      items.push({
        key,
        value: String(row.value ?? ""),
        label: String(row.label ?? ""),
        description: String(row.description ?? ""),
      });
    });

    const pendingKey = String(newVariableKey || "").trim();
    if (pendingKey) {
      if (!/^[A-Za-z0-9_.-]+$/.test(pendingKey)) {
        setVariablesMsg("Invalid key");
        return;
      }
      items.push({
        key: pendingKey,
        value: String(newVariableValue ?? ""),
        label: "",
        description: "",
      });
    }

    if (!items.length) {
      setVariablesMsg("No variables to save");
      return;
    }

    setVariablesSaving(true);
    setVariablesMsg("");
    try {
      const r = await fetch("/api/variables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!r.ok) throw new Error(await r.text());
      setNewVariableKey("");
      setNewVariableValue("");
      setVariablesMsg("Saved ✓");
      await loadVariables();
      setTimeout(() => setVariablesMsg(""), 1200);
    } catch (e) {
      console.error("save variables:", e);
      setVariablesMsg("Save failed");
    } finally {
      setVariablesSaving(false);
    }
  };

  const copyVariableToken = async (key) => {
    const token = `{{${key}}}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(token);
      } else {
        const el = document.createElement("textarea");
        el.value = token;
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.focus();
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setVariablesMsg(`Copied ${token}`);
      setTimeout(() => setVariablesMsg(""), 1200);
    } catch (e) {
      console.error("copy variable:", e);
      setVariablesMsg("Copy failed");
    }
  };

  const deleteVariable = async (key) => {
    setVariablesSaving(true);
    setVariablesMsg("");
    try {
      const r = await fetch(`/api/variables/${encodeURIComponent(key)}`, { method: "DELETE" });
      if (!r.ok) throw new Error(await r.text());
      setVariablesMsg("Deleted ✓");
      setConfirmDeleteVariableKey("");
      await loadVariables();
      setTimeout(() => setVariablesMsg(""), 1200);
    } catch (e) {
      console.error("delete variable:", e);
      setVariablesMsg("Delete failed");
    } finally {
      setVariablesSaving(false);
    }
  };

  const updateSourceRow = (idx, field, value) => {
    setConfirmDeleteSourceId("");
    setSources((rows) => rows.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  };

  const updateSourceMapping = (sourceIdx, mappingIdx, field, value) => {
    setSources((rows) => rows.map((row, i) => {
      if (i !== sourceIdx) return row;
      const nextMappings = (row.mappings || []).map((mapping, j) => (
        j === mappingIdx ? { ...mapping, [field]: value } : mapping
      ));
      return { ...row, mappings: nextMappings };
    }));
  };

  const addSourceMapping = (sourceIdx) => {
    setSources((rows) => rows.map((row, i) => (
      i === sourceIdx
        ? { ...row, mappings: [...(row.mappings || []), { key: "", path: "", prefix: "", suffix: "", decimals: "" }] }
        : row
    )));
  };

  const removeSourceMapping = (sourceIdx, mappingIdx) => {
    setSources((rows) => rows.map((row, i) => (
      i === sourceIdx
        ? { ...row, mappings: (row.mappings || []).filter((_, j) => j !== mappingIdx) }
        : row
    )));
  };

  const addSource = () => {
    setSources((rows) => [
      ...rows,
      {
        id: "",
        name: "",
        type: "json_poll",
        enabled: true,
        url: "",
        method: "GET",
        body: "",
        intervalSec: 300,
        mappings: [{ key: "", path: "", prefix: "", suffix: "", decimals: "" }],
        config: {},
        lastKeys: [],
        lastRunAt: null,
        lastStatus: "",
        lastError: "",
      },
    ]);
    setVariablesTab("sources");
    setVariablesOpen(true);
    setShowAdvancedSources(true);
    setExpandedSourceId(`new-${sources.length}`);
  };

  const normalizeSourcePayload = (source) => {
    const type = String(source.type || "json_poll");
    if (type === "clock_local") {
      return {
        name: String(source.name || "").trim() || "Untitled Source",
        type,
        enabled: !!source.enabled,
        intervalSec: Math.max(1, Number(source.intervalSec || 1) || 1),
        timezone: String(source.config?.timezone || "UTC").trim() || "UTC",
        format: String(source.config?.format || "HH:mm:ss").trim() || "HH:mm:ss",
        variableKey: String(source.config?.variableKey || "").trim(),
      };
    }

    return {
      name: String(source.name || "").trim() || "Untitled Source",
      type: type === "xml_poll" ? "xml_poll" : "json_poll",
      enabled: !!source.enabled,
      url: String(source.url || "").trim(),
      method: String(source.method || "GET").toUpperCase(),
      body: String(source.body || ""),
      intervalSec: Math.max(10, Number(source.intervalSec || 300) || 300),
      mappings: (source.mappings || [])
        .map((mapping) => ({
          key: String(mapping.key || "").trim(),
          path: String(mapping.path || "").trim(),
          prefix: String(mapping.prefix || ""),
          suffix: String(mapping.suffix || ""),
          ...(String(mapping.decimals ?? "").trim() !== ""
            ? { decimals: Math.max(0, Math.min(6, Number(mapping.decimals) || 0)) }
            : {}),
        }))
        .filter((mapping) => mapping.key && mapping.path),
    };
  };

  const saveSource = async (source) => {
    const payload = normalizeSourcePayload(source);
    if ((payload.type === "json_poll" || payload.type === "xml_poll") && !payload.url) {
      setSourcesMsg("Source URL required");
      return;
    }
    if ((payload.type === "json_poll" || payload.type === "xml_poll") && !payload.mappings.length) {
      setSourcesMsg("Add at least one valid mapping");
      return;
    }
    if (payload.type === "clock_local" && !/^[A-Za-z0-9_.-]+$/.test(payload.variableKey || "")) {
      setSourcesMsg("Clock variable key required");
      return;
    }

    setSourcesLoading(true);
    setSourcesMsg("");
    try {
      const r = await fetch(source.id ? `/api/variable-sources/${source.id}` : "/api/variable-sources", {
        method: source.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error(await r.text());
      setSourcesMsg(source.id ? "Source updated ✓" : "Source created ✓");
      await loadSources();
      setTimeout(() => setSourcesMsg(""), 1200);
    } catch (e) {
      console.error("save source:", e);
      setSourcesMsg("Save failed");
    } finally {
      setSourcesLoading(false);
    }
  };

  const runSourceNow = async (sourceId) => {
    if (!sourceId) return;
    setSourcesLoading(true);
    setSourcesMsg("");
    try {
      const r = await fetch(`/api/variable-sources/${sourceId}/run`, { method: "POST" });
      if (!r.ok) throw new Error(await r.text());
      const data = await r.json();
      setSourcesMsg(data.ok ? `Run complete (${data.updated || 0} updated)` : `Run failed: ${data.error || "unknown error"}`);
      await Promise.all([loadSources(), loadVariables()]);
      setTimeout(() => setSourcesMsg(""), 1800);
    } catch (e) {
      console.error("run source:", e);
      setSourcesMsg("Run failed");
    } finally {
      setSourcesLoading(false);
    }
  };

  const deleteSource = async (sourceId, sourceToken = "") => {
    if (!sourceId) {
      setSources((rows) => rows.filter((row, idx) => ((row.id || `new-${idx}`) !== sourceToken)));
      setConfirmDeleteSourceId("");
      return;
    }
    setSourcesLoading(true);
    setSourcesMsg("");
    try {
      const r = await fetch(`/api/variable-sources/${sourceId}`, { method: "DELETE" });
      if (!r.ok) throw new Error(await r.text());
      setSourcesMsg("Source deleted ✓");
      setConfirmDeleteSourceId("");
      await loadSources();
      setTimeout(() => setSourcesMsg(""), 1200);
    } catch (e) {
      console.error("delete source:", e);
      setSourcesMsg("Delete failed");
    } finally {
      setSourcesLoading(false);
    }
  };

  const createWeatherPreset = async () => {
    const location = String(weatherPreset.location || "").trim();
    const prefix = String(weatherPreset.prefix || "weather").trim().replace(/[^A-Za-z0-9_.-]/g, "_");
    if (!location) {
      setSourcesMsg("Enter a ZIP code or city");
      return;
    }
    if (!prefix) {
      setSourcesMsg("Variable prefix required");
      return;
    }

    setSourcesLoading(true);
    setSourcesMsg("");
    try {
      const qs = new URLSearchParams({
        name: location,
        count: "1",
        language: "en",
        format: "json",
      });
      if (/^\d{5}$/.test(location)) qs.set("countryCode", "US");
      const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${qs.toString()}`);
      if (!geoRes.ok) throw new Error("Geocoding failed");
      const geo = await geoRes.json();
      const hit = Array.isArray(geo.results) ? geo.results[0] : null;
      if (!hit) throw new Error("Location not found");
      const tempUnit = weatherPreset.unit === "celsius" ? "celsius" : "fahrenheit";
      const tempSuffix = tempUnit === "celsius" ? "°C" : "°F";
      const payload = {
        name: String(weatherPreset.name || "Weather").trim() || "Weather",
        type: "json_poll",
        enabled: true,
        url: `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(hit.latitude)}&longitude=${encodeURIComponent(hit.longitude)}&current=temperature_2m,relative_humidity_2m,weather_code&temperature_unit=${tempUnit}`,
        method: "GET",
        intervalSec: Math.max(10, Number(weatherPreset.intervalSec || 300) || 300),
        mappings: [
          { key: `${prefix}_temp`, path: "current.temperature_2m", suffix: tempSuffix, decimals: 0 },
          { key: `${prefix}_humidity`, path: "current.relative_humidity_2m", suffix: "%", decimals: 0 },
          { key: `${prefix}_code`, path: "current.weather_code" },
        ],
      };
      const r = await fetch("/api/variable-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error(await r.text());
      setSourcesMsg("Weather source created ✓");
      setSourcePresetType("");
      await loadSources();
      setTimeout(() => setSourcesMsg(""), 1500);
    } catch (e) {
      console.error("createWeatherPreset:", e);
      setSourcesMsg(String(e.message || "Weather setup failed"));
    } finally {
      setSourcesLoading(false);
    }
  };

  const createTimePreset = async () => {
    const variableKey = String(timePreset.variableKey || "").trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(variableKey)) {
      setSourcesMsg("Clock variable key required");
      return;
    }
    setSourcesLoading(true);
    setSourcesMsg("");
    try {
      const payload = {
        name: String(timePreset.name || "Clock").trim() || "Clock",
        type: "clock_local",
        enabled: true,
        intervalSec: Math.max(1, Number(timePreset.intervalSec || 1) || 1),
        timezone: String(timePreset.timezone || "UTC").trim() || "UTC",
        format: String(timePreset.format || "HH:mm:ss").trim() || "HH:mm:ss",
        variableKey,
      };
      const r = await fetch("/api/variable-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error(await r.text());
      setSourcesMsg("Clock source created ✓");
      setSourcePresetType("");
      await loadSources();
      setTimeout(() => setSourcesMsg(""), 1500);
    } catch (e) {
      console.error("createTimePreset:", e);
      setSourcesMsg("Clock setup failed");
    } finally {
      setSourcesLoading(false);
    }
  };

  const uploadAsset = async () => {
    if (!assetFile) {
      setAssetsMsg("Choose a PNG first");
      return;
    }
    setAssetsLoading(true);
    setAssetsMsg("");
    try {
      const fd = new FormData();
      fd.append("file", assetFile);
      if (assetUploadName.trim()) fd.append("name", assetUploadName.trim());
      const r = await fetch("/api/led-assets", { method: "POST", body: fd });
      if (!r.ok) throw new Error(await r.text());
      setAssetFile(null);
      setAssetUploadName("");
      setAssetsMsg("Asset uploaded ✓");
      await loadAssets();
      setTimeout(() => setAssetsMsg(""), 1200);
    } catch (e) {
      console.error("uploadAsset:", e);
      setAssetsMsg("Upload failed");
    } finally {
      setAssetsLoading(false);
    }
  };

  const renameAsset = async (asset) => {
    const name = String(asset.name || "").trim();
    if (!name) {
      setAssetsMsg("Asset name required");
      return;
    }
    if (!window.confirm('Renaming this asset can break existing [[icon:...]] references in signs. Continue?')) {
      return;
    }
    setAssetsLoading(true);
    setAssetsMsg("");
    try {
      const r = await fetch(`/api/led-assets/${asset.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!r.ok) throw new Error(await r.text());
      setAssetsMsg("Asset renamed ✓");
      await loadAssets();
      setTimeout(() => setAssetsMsg(""), 1200);
    } catch (e) {
      console.error("renameAsset:", e);
      setAssetsMsg("Rename failed");
    } finally {
      setAssetsLoading(false);
    }
  };

  const deleteAsset = async (assetId) => {
    setAssetsLoading(true);
    setAssetsMsg("");
    try {
      const r = await fetch(`/api/led-assets/${assetId}`, { method: "DELETE" });
      if (!r.ok) throw new Error(await r.text());
      setConfirmDeleteAssetId("");
      setAssetsMsg("Asset deleted ✓");
      await loadAssets();
      setTimeout(() => setAssetsMsg(""), 1200);
    } catch (e) {
      console.error("deleteAsset:", e);
      setAssetsMsg("Delete failed");
    } finally {
      setAssetsLoading(false);
    }
  };

  useEffect(() => {
    attachSocket();
    fetchDisplays();
    loadVariables();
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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search || "");
    const modal = String(params.get("modal") || "").toLowerCase();
    if (modal === "variables") {
      openVariablesModal("variables");
    } else if (modal === "assets") {
      openAssetsModal();
    }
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

  const toggleDisplayAutomation = async (displayId) => {
    const d = displays[displayId];
    if (!d) return;
    const current = safeParseJson(d.configJson || "", {});
    const currentMode = String(current.automationMode || "manual").toLowerCase() === "auto" ? "auto" : "manual";
    const automation = automationMap[displayId] || null;
    const nextMode = currentMode === "auto" && automation?.running ? "manual" : "auto";
    try {
      const r = await fetch(`/api/displays/${displayId}/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: d.type || "browser",
          endpoint: d.endpoint || "",
          config: {
            ...current,
            automationMode: nextMode,
          },
        }),
      });
      if (!r.ok) throw new Error(await r.text());
      fetchDisplays();
    } catch (e) {
      console.error("toggleDisplayAutomation:", e);
      alert("Unable to change automation.");
    }
  };

  const stopDisplayNow = async (displayId) => {
    try {
      const r = await fetch(`/api/displays/${displayId}/clear`, { method: "POST" });
      if (!r.ok) throw new Error(await r.text());
      fetchDisplays();
    } catch (e) {
      console.error("stopDisplayNow:", e);
      alert("Unable to stop display.");
    }
  };

  // DnD reorder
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
  const toggleHideSearch = (nextHidden) => { setHideSearch(nextHidden); setLsBool("su_hide_search", nextHidden); };
  const toggleFollowPlay = (val) => { setFollowPlay(val); setLsBool("su_follow_play", val); };
  const toggleCursorHide = (val) => { setCursorHide(val); setLsBool("su_cursor_hide_enabled", val); };
  const changeCursorSecs = (n) => {
    const clamped = Math.max(1, Math.min(99, n || 3));
    setCursorSecs(clamped); setLsNum("su_cursor_hide_secs", clamped);
  };

  const formatStamp = (ts) => {
    if (!ts) return "Never";
    try {
      return new Date(ts).toLocaleString();
    } catch {
      return "Never";
    }
  };

  return (
    <div className="su-page">
      {/* Splash overlay on blank background; content only renders after fade-out */}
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
              <button className="su-btn-ghost" onClick={() => openVariablesModal("variables")}>
                Variables
              </button>
              <button className="su-btn-ghost" onClick={openAssetsModal}>
                Assets
              </button>
              <button className="su-btn su-btn-blue" onClick={fetchDisplays}>Refresh</button>
              <button className="su-iconbtn" aria-label="Open settings" onClick={()=>setOpenSettings(true)} title="Settings">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/>
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1z"/>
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

          {visibleIds.length === 0 ? (
            <p style={{ color: "var(--ink-dim)" }}>No displays found.</p>
          ) : (
            <div className="su-grid">
              {visibleIds.map((id, idx) => {
                const d = displays[id];
                const automation = automationMap[id] || null;
                const isAutoPlaying = automation?.mode === "auto" && !!automation?.running;
                const showPlayButton = !isAutoPlaying;
                const displayTypeLabel = (d?.type || "browser") === "led" ? "LED Display" : "Browser Display";
                return (
                  <div
                    key={id}
                    className="su-card"
                    draggable
                    onDragStart={onCardDragStart(idx)}
                    onDragOver={onCardDragOver(idx)}
                    onDragEnd={onCardDragEnd}
                    style={{
                      cursor: "grab",
                      position: "relative",
                      overflow: "hidden",
                      borderColor: isAutoPlaying ? "rgba(34,197,94,0.35)" : undefined,
                    }}
                  >
                    {isAutoPlaying && (
                      <div
                        aria-hidden="true"
                        style={{
                          position: "absolute",
                          inset: 0,
                          background: "linear-gradient(180deg, rgba(2,44,34,0.96), rgba(6,34,28,0.98))",
                          pointerEvents: "none",
                          zIndex: 0,
                        }}
                      />
                    )}
                    <div style={{ position: "relative", zIndex: 1 }}>
                      <div className="su-row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 4 }}>
                        <div className="su-card-name" style={{ marginBottom: 0 }}>{d.name}</div>
                        <div className="su-row" style={{ gap: 6, marginBottom: 0, flexShrink: 0 }}>
                          <button
                            className="su-iconbtn"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleDisplayAutomation(id);
                            }}
                            title={showPlayButton ? "Play automation" : "Pause automation"}
                            aria-label={showPlayButton ? "Play automation" : "Pause automation"}
                            style={{
                              width: 34,
                              minWidth: 34,
                              minHeight: 34,
                              height: 34,
                              padding: 0,
                              borderRadius: 9,
                              justifyContent: "center",
                              border: "1px solid rgba(148,163,184,0.35)",
                            }}
                          >
                            {showPlayButton ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M8 5.14v13.72c0 .74.8 1.2 1.44.82l10.08-6.86a.95.95 0 0 0 0-1.64L9.44 4.32A.95.95 0 0 0 8 5.14Z" />
                              </svg>
                            ) : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <rect x="6" y="5" width="4" height="14" rx="1.5" />
                                <rect x="14" y="5" width="4" height="14" rx="1.5" />
                              </svg>
                            )}
                          </button>
                          <button
                            className="su-iconbtn"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              stopDisplayNow(id);
                            }}
                            title="Stop display"
                            aria-label="Stop display"
                            style={{
                              width: 34,
                              minWidth: 34,
                              minHeight: 34,
                              height: 34,
                              padding: 0,
                              borderRadius: 9,
                              justifyContent: "center",
                              border: "1px solid rgba(148,163,184,0.35)",
                            }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <rect x="6" y="6" width="12" height="12" rx="2" />
                            </svg>
                          </button>
                        </div>
                      </div>
                      <div className="su-card-meta">{displayTypeLabel}</div>
                      <div className="su-card-meta" style={{ marginBottom: 8 }}>Active Sign: {activeSignMap[id] ?? "—"}</div>
                      <div className="su-row" style={{ marginBottom: 8 }}>
                        <Link className="su-btn su-btn-blue" to={`/edit/${id}`} style={{ width: "100%", justifyContent: "center" }}>Edit Playlist</Link>
                      </div>
                      <div className="su-row" style={{ marginBottom: 8 }}>
                        <Link className="su-btn su-btn-blue" to={`/display/${id}`} style={{ width: "100%", justifyContent: "center" }}>Open Display</Link>
                      </div>
                      <div className="su-row" style={{ gap: 8 }}>
                        <button className="su-btn-ghost" onClick={() => renameDisplay(id)} style={{ flex: 1, justifyContent: "center" }}>Rename</button>
                        <button
                          className="su-btn-ghost"
                          style={{ borderColor: "#7f1d1d", color: "#fecaca", flex: 1, justifyContent: "center" }}
                          onClick={() => deleteDisplay(id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <SettingsDialog
            open={openSettings}
            onClose={()=>setOpenSettings(false)}
            // Dashboard
            hideSearch={hideSearch}
            onToggleHideSearch={toggleHideSearch}
            onResetSplash={resetSplashNow}
            onAfterRestore={fetchDisplays}
            // Editor
            followPlay={followPlay}
            onToggleFollowPlay={toggleFollowPlay}
            // Display (NEW)
            cursorHide={cursorHide}
            cursorSecs={cursorSecs}
            onToggleCursorHide={toggleCursorHide}
            onChangeCursorSecs={changeCursorSecs}
          />

          {variablesOpen && (
            <div className="su-modal-wrapper" role="dialog" aria-modal="true" aria-labelledby="su-variables-title">
              <div className="su-modal-backdrop" onClick={() => setVariablesOpen(false)} />
              <div className="su-modal" style={{ width: "min(760px, 92vw)" }}>
                <div className="su-modal-header">
                  <div id="su-variables-title" className="su-modal-title">Variables</div>
                  <button className="su-iconbtn" aria-label="Close variables" onClick={() => setVariablesOpen(false)} title="Close">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M6 6l12 12" />
                      <path d="M18 6L6 18" />
                    </svg>
                  </button>
                </div>

                <div className="su-modal-body">
                  <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <div className="su-card-meta">Use placeholders like <code>{"{{team_name}}"}</code> in sign text.</div>
                    <div className="su-row" style={{ gap: 8 }}>
                      <button
                        className={variablesTab === "variables" ? "su-btn" : "su-btn-ghost"}
                        onClick={() => setVariablesTab("variables")}
                        type="button"
                      >
                        Variables
                      </button>
                      <button
                        className={variablesTab === "sources" ? "su-btn" : "su-btn-ghost"}
                        onClick={() => setVariablesTab("sources")}
                        type="button"
                      >
                        Sources
                      </button>
                    </div>
                  </div>

                  {variablesTab === "variables" ? (
                    variablesLoading ? (
                      <div className="su-card-meta">Loading variables…</div>
                    ) : (
                      <>
                        {variables.map((row, idx) => {
                          const key = String(row.key || "").trim();
                          const confirmDelete = confirmDeleteVariableKey === key && !!key;
                          return (
                            <div key={`${row.key}-${idx}`} style={{ marginBottom: 12, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
                              <div className="su-controls-row" style={{ marginBottom: 6 }}>
                                <input
                                  className="su-input"
                                  value={row.key}
                                  onChange={(e) => updateVariableRow(idx, "key", e.target.value)}
                                  placeholder="key"
                                  style={{ width: 220 }}
                                />
                                <input
                                  className="su-input"
                                  value={row.value}
                                  onChange={(e) => updateVariableRow(idx, "value", e.target.value)}
                                  placeholder="value"
                                  style={{ flex: "1 1 320px", minWidth: 220 }}
                                />
                                <button
                                  className="su-iconbtn"
                                  onClick={() => copyVariableToken(key)}
                                  disabled={!key}
                                  title="Copy {{variable_name}}"
                                  type="button"
                                >
                                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="9" y="9" width="11" height="11" rx="2" />
                                    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
                                  </svg>
                                </button>
                                <button
                                  className="su-iconbtn"
                                  onClick={() => (confirmDelete ? deleteVariable(key) : setConfirmDeleteVariableKey(key))}
                                  disabled={!key || variablesSaving}
                                  title={confirmDelete ? "Confirm delete" : "Delete variable"}
                                  type="button"
                                  style={confirmDelete ? { borderColor: "#7f1d1d", color: "#fecaca" } : undefined}
                                >
                                  {confirmDelete ? (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M20 6L9 17l-5-5" />
                                    </svg>
                                  ) : (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M3 6h18" />
                                      <path d="M8 6V4h8v2" />
                                      <path d="M19 6l-1 14H6L5 6" />
                                      <path d="M10 11v6" />
                                      <path d="M14 11v6" />
                                    </svg>
                                  )}
                                </button>
                              </div>
                              <div className="su-controls-row" style={{ marginBottom: 0 }}>
                                <input
                                  className="su-input"
                                  value={row.label || ""}
                                  onChange={(e) => updateVariableRow(idx, "label", e.target.value)}
                                  placeholder="label (optional)"
                                  style={{ width: 220 }}
                                />
                                <input
                                  className="su-input"
                                  value={row.description || ""}
                                  onChange={(e) => updateVariableRow(idx, "description", e.target.value)}
                                  placeholder="description (optional)"
                                  style={{ flex: "1 1 320px", minWidth: 220 }}
                                />
                              </div>
                            </div>
                          );
                        })}

                        <div style={{ marginTop: 14, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
                          <div className="su-controls-row" style={{ marginBottom: 0 }}>
                            <input
                              className="su-input"
                              value={newVariableKey}
                              onChange={(e) => setNewVariableKey(e.target.value)}
                              placeholder="new_key"
                              style={{ width: 220 }}
                            />
                            <input
                              className="su-input"
                              value={newVariableValue}
                              onChange={(e) => setNewVariableValue(e.target.value)}
                              placeholder="new value"
                              style={{ flex: "1 1 320px", minWidth: 220 }}
                            />
                          </div>
                        </div>
                      </>
                    )
                  ) : (
                    <>
                      <div className="su-card" style={{ marginBottom: 12, padding: 14 }}>
                        <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                          <div>
                            <div className="su-card-name" style={{ marginBottom: 4 }}>Quick Start</div>
                            <div className="su-card-meta">Use a preset to create a source without building the API/mapping details by hand.</div>
                          </div>
                          <label className="su-card-meta" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <input
                              type="checkbox"
                              checked={showAdvancedSources}
                              onChange={(e) => setShowAdvancedSources(e.target.checked)}
                            />
                            Advanced
                          </label>
                        </div>
                        <div className="su-row" style={{ gap: 8, marginBottom: sourcePresetType ? 12 : 0 }}>
                          <button
                            className={sourcePresetType === "weather" ? "su-btn" : "su-btn-ghost"}
                            onClick={() => setSourcePresetType(sourcePresetType === "weather" ? "" : "weather")}
                            type="button"
                          >
                            Weather
                          </button>
                          <button
                            className={sourcePresetType === "time" ? "su-btn" : "su-btn-ghost"}
                            onClick={() => setSourcePresetType(sourcePresetType === "time" ? "" : "time")}
                            type="button"
                          >
                            Time
                          </button>
                          <button className="su-btn-ghost" type="button" onClick={() => setSourcePresetType(sourcePresetType === "import" ? "" : "import")}>Import definition</button>
                          {showAdvancedSources && (
                            <button className="su-btn-ghost" onClick={addSource} type="button">
                              New Advanced Source
                            </button>
                          )}
                        </div>

                        {sourcePresetType === "import" && <SourceDefinitionImport onInstalled={() => {
                          setSourcePresetType("");
                          setSourcesMsg("Source enabled");
                          loadSources();
                        }} />}
                        {sourcePresetType === "weather" && (
                          <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
                            <div className="su-controls-row" style={{ marginBottom: 8 }}>
                              <input
                                className="su-input"
                                value={weatherPreset.name}
                                onChange={(e) => setWeatherPreset((v) => ({ ...v, name: e.target.value }))}
                                placeholder="Source name"
                                style={{ width: 180 }}
                              />
                              <input
                                className="su-input"
                                value={weatherPreset.location}
                                onChange={(e) => setWeatherPreset((v) => ({ ...v, location: e.target.value }))}
                                placeholder="ZIP or city"
                                style={{ flex: "1 1 220px", minWidth: 180 }}
                              />
                              <input
                                className="su-input"
                                type="number"
                                min="10"
                                step="1"
                                value={weatherPreset.intervalSec}
                                onChange={(e) => setWeatherPreset((v) => ({ ...v, intervalSec: e.target.value }))}
                                placeholder="300"
                                style={{ width: 110 }}
                              />
                            </div>
                            <div className="su-controls-row" style={{ marginBottom: 8 }}>
                              <input
                                className="su-input"
                                value={weatherPreset.prefix}
                                onChange={(e) => setWeatherPreset((v) => ({ ...v, prefix: e.target.value }))}
                                placeholder="variable prefix"
                                style={{ width: 180 }}
                              />
                              <select
                                className="su-input"
                                value={weatherPreset.unit}
                                onChange={(e) => setWeatherPreset((v) => ({ ...v, unit: e.target.value }))}
                                style={{ width: 180 }}
                              >
                                <option value="fahrenheit">Fahrenheit</option>
                                <option value="celsius">Celsius</option>
                              </select>
                            </div>
                            <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                              <div className="su-card-meta">Creates: temp, humidity, code</div>
                              <div className="su-row" style={{ gap: 8 }}>
                                <button className="su-btn-ghost" onClick={() => setSourcePresetType("")} type="button">Cancel</button>
                                <button className="su-btn" onClick={createWeatherPreset} disabled={sourcesLoading} type="button">Create Source</button>
                              </div>
                            </div>
                          </div>
                        )}

                        {sourcePresetType === "time" && (
                          <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
                            <div className="su-controls-row" style={{ marginBottom: 8 }}>
                              <input
                                className="su-input"
                                value={timePreset.name}
                                onChange={(e) => setTimePreset((v) => ({ ...v, name: e.target.value }))}
                                placeholder="Source name"
                                style={{ width: 180 }}
                              />
                              <input
                                className="su-input"
                                value={timePreset.timezone}
                                onChange={(e) => setTimePreset((v) => ({ ...v, timezone: e.target.value }))}
                                placeholder="America/New_York"
                                style={{ flex: "1 1 240px", minWidth: 200 }}
                              />
                              <input
                                className="su-input"
                                type="number"
                                min="1"
                                step="1"
                                value={timePreset.intervalSec}
                                onChange={(e) => setTimePreset((v) => ({ ...v, intervalSec: e.target.value }))}
                                placeholder="1"
                                style={{ width: 90 }}
                              />
                            </div>
                            <div className="su-controls-row" style={{ marginBottom: 8 }}>
                              <input
                                className="su-input"
                                value={timePreset.variableKey}
                                onChange={(e) => setTimePreset((v) => ({ ...v, variableKey: e.target.value }))}
                                placeholder="clock_now"
                                style={{ width: 180 }}
                              />
                              <select
                                className="su-input"
                                value={timePreset.format}
                                onChange={(e) => setTimePreset((v) => ({ ...v, format: e.target.value }))}
                                style={{ width: 180 }}
                              >
                                <option value="HH:mm:ss">HH:MM:SS</option>
                                <option value="HH:mm">HH:MM</option>
                                <option value="h:mm A">h:mm A</option>
                              </select>
                            </div>
                            <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                              <div className="su-card-meta">Built-in local clock source, no external API required.</div>
                              <div className="su-row" style={{ gap: 8 }}>
                                <button className="su-btn-ghost" onClick={() => setSourcePresetType("")} type="button">Cancel</button>
                                <button className="su-btn" onClick={createTimePreset} disabled={sourcesLoading} type="button">Create Source</button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {countdownSources.map(({ key, name }) => (
                        <div key={key} className="su-card" style={{ marginBottom: 12, padding: 14 }}>
                          <div className="su-card-name">{name}</div>
                          <div className="su-card-meta">Browser countdown · Configured on server</div>
                          <code>{"{{" + key + "}}"}</code>
                        </div>
                      ))}
                      {sourcesLoading && !sources.length ? (
                        <div className="su-card-meta">Loading sources…</div>
                      ) : !sources.length ? (
                        countdownSources.length ? null : <div className="su-card-meta">No sources yet.</div>
                      ) : sources.map((source, idx) => {
                        const sourceToken = source.id || `new-${idx}`;
                        const confirmDelete = confirmDeleteSourceId === sourceToken;
                        const isExpanded = expandedSourceId === sourceToken;
                        const chipKeys = Array.from(new Set([...(source.lastKeys || []), ...(source.variableKeys || [])])).filter(Boolean);
                        return (
                          <div key={sourceToken} className="su-card" style={{ marginBottom: 12, padding: 14 }}>
                            <div className="su-row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="su-card-name" style={{ marginBottom: 4 }}>
                                  {source.name || "Untitled Source"} <span className="su-card-meta">({source.type || "json_poll"})</span>
                                </div>
                                <div className="su-card-meta" style={{ marginBottom: 4 }}>
                                  {source.enabled ? "Enabled" : "Disabled"} | Last Run: {formatStamp(source.lastRunAt)} | Status: {source.lastStatus || "Not run yet"}
                                </div>
                                {!!chipKeys.length && (
                                  <div className="su-row" style={{ gap: 6, flexWrap: "wrap" }}>
                                    {chipKeys.map((key) => (
                                      <span key={`${sourceToken}-${key}`} style={{ padding: "2px 8px", borderRadius: 999, background: "rgba(59,130,246,0.15)", color: "#bfdbfe", fontSize: 12 }}>
                                        {key}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {source.lastError ? (
                                  <div style={{ color: "#fecaca", fontSize: 12, marginTop: 6 }}>{source.lastError}</div>
                                ) : null}
                              </div>
                              <div className="su-row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                                {source.id ? (
                                  <button className="su-btn-ghost" onClick={() => runSourceNow(source.id)} disabled={sourcesLoading} type="button">
                                    Run Now
                                  </button>
                                ) : null}
                                <button
                                  className="su-btn-ghost"
                                  onClick={() => {
                                    setShowAdvancedSources(true);
                                    setExpandedSourceId(isExpanded ? "" : sourceToken);
                                  }}
                                  type="button"
                                >
                                  {isExpanded ? "Hide" : "Edit"}
                                </button>
                                <button
                                  className="su-btn-ghost"
                                  onClick={() => {
                                    updateSourceRow(idx, "enabled", !source.enabled);
                                    setTimeout(() => saveSource({ ...source, enabled: !source.enabled }), 0);
                                  }}
                                  disabled={sourcesLoading}
                                  type="button"
                                >
                                  {source.enabled ? "Disable" : "Enable"}
                                </button>
                                <button
                                  className="su-btn-ghost"
                                  onClick={() => (confirmDelete ? deleteSource(source.id, sourceToken) : setConfirmDeleteSourceId(sourceToken))}
                                  disabled={sourcesLoading}
                                  type="button"
                                  style={confirmDelete ? { borderColor: "#7f1d1d", color: "#fecaca" } : undefined}
                                >
                                  {confirmDelete ? "Confirm Delete" : "Delete"}
                                </button>
                              </div>
                            </div>

                            {showAdvancedSources && isExpanded && (
                              <div style={{ marginTop: 12, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 12 }}>
                                <div className="su-controls-row" style={{ marginBottom: 8 }}>
                                  <input
                                    className="su-input"
                                    value={source.name || ""}
                                    onChange={(e) => updateSourceRow(idx, "name", e.target.value)}
                                    placeholder="Source name"
                                    style={{ flex: "1 1 240px", minWidth: 180 }}
                                  />
                                  <select
                                    className="su-input"
                                    value={source.type || "json_poll"}
                                    onChange={(e) => updateSourceRow(idx, "type", e.target.value)}
                                    style={{ width: 150 }}
                                  >
                                    <option value="json_poll">json_poll</option>
                                    <option value="xml_poll">xml_poll</option>
                                    <option value="clock_local">clock_local</option>
                                  </select>
                                  <input
                                    className="su-input"
                                    type="number"
                                    min={source.type === "clock_local" ? 1 : 10}
                                    step="1"
                                    value={source.intervalSec || (source.type === "clock_local" ? 1 : 300)}
                                    onChange={(e) => updateSourceRow(idx, "intervalSec", e.target.value)}
                                    placeholder={source.type === "clock_local" ? "1" : "300"}
                                    style={{ width: 110 }}
                                  />
                                </div>

                                {source.type === "clock_local" ? (
                                  <div className="su-controls-row" style={{ marginBottom: 8 }}>
                                    <input
                                      className="su-input"
                                      value={source.config?.timezone || ""}
                                      onChange={(e) => updateSourceRow(idx, "config", { ...(source.config || {}), timezone: e.target.value })}
                                      placeholder="America/New_York"
                                      style={{ flex: "1 1 220px", minWidth: 180 }}
                                    />
                                    <select
                                      className="su-input"
                                      value={source.config?.format || "HH:mm:ss"}
                                      onChange={(e) => updateSourceRow(idx, "config", { ...(source.config || {}), format: e.target.value })}
                                      style={{ width: 160 }}
                                    >
                                      <option value="HH:mm:ss">HH:MM:SS</option>
                                      <option value="HH:mm">HH:MM</option>
                                      <option value="h:mm A">h:mm A</option>
                                    </select>
                                    <input
                                      className="su-input"
                                      value={source.config?.variableKey || ""}
                                      onChange={(e) => updateSourceRow(idx, "config", { ...(source.config || {}), variableKey: e.target.value })}
                                      placeholder="clock_now"
                                      style={{ width: 160 }}
                                    />
                                  </div>
                                ) : (
                                  <>
                                    <div className="su-controls-row" style={{ marginBottom: 8 }}>
                                      <input
                                        className="su-input"
                                        value={source.url || ""}
                                        onChange={(e) => updateSourceRow(idx, "url", e.target.value)}
                                        placeholder="https://api.example.com/data"
                                        style={{ flex: "1 1 420px", minWidth: 220 }}
                                      />
                                      <select
                                        className="su-input"
                                        value={source.method || "GET"}
                                        onChange={(e) => updateSourceRow(idx, "method", e.target.value)}
                                        style={{ width: 110 }}
                                      >
                                        <option value="GET">GET</option>
                                        <option value="POST">POST</option>
                                      </select>
                                    </div>
                                    <div className="su-card-meta" style={{ marginBottom: 8 }}>Mappings</div>
                                    {(source.mappings || []).map((mapping, mappingIdx) => (
                                      <div key={`${source.id || idx}-map-${mappingIdx}`} className="su-controls-row" style={{ marginBottom: 6 }}>
                                        <input
                                          className="su-input"
                                          value={mapping.key || ""}
                                          onChange={(e) => updateSourceMapping(idx, mappingIdx, "key", e.target.value)}
                                          placeholder="variable_key"
                                          style={{ width: 150 }}
                                        />
                                        <input
                                          className="su-input"
                                          value={mapping.path || ""}
                                          onChange={(e) => updateSourceMapping(idx, mappingIdx, "path", e.target.value)}
                                          placeholder="e.g. data.value or rss.channel.item.0.title"
                                          style={{ flex: "1 1 220px", minWidth: 160 }}
                                        />
                                        <input
                                          className="su-input"
                                          value={mapping.prefix || ""}
                                          onChange={(e) => updateSourceMapping(idx, mappingIdx, "prefix", e.target.value)}
                                          placeholder="prefix"
                                          style={{ width: 90 }}
                                        />
                                        <input
                                          className="su-input"
                                          value={mapping.suffix || ""}
                                          onChange={(e) => updateSourceMapping(idx, mappingIdx, "suffix", e.target.value)}
                                          placeholder="suffix"
                                          style={{ width: 90 }}
                                        />
                                        <input
                                          className="su-input"
                                          type="number"
                                          min="0"
                                          max="6"
                                          step="1"
                                          value={mapping.decimals ?? ""}
                                          onChange={(e) => updateSourceMapping(idx, mappingIdx, "decimals", e.target.value)}
                                          placeholder="dec"
                                          style={{ width: 74 }}
                                        />
                                        <button className="su-iconbtn" onClick={() => removeSourceMapping(idx, mappingIdx)} type="button" title="Remove mapping">
                                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M3 6h18" />
                                            <path d="M8 6V4h8v2" />
                                            <path d="M19 6l-1 14H6L5 6" />
                                          </svg>
                                        </button>
                                      </div>
                                    ))}
                                    <button className="su-btn-ghost" onClick={() => addSourceMapping(idx)} type="button">Add Mapping</button>
                                  </>
                                )}

                                <div className="su-row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 10 }}>
                                  <button className="su-btn" onClick={() => saveSource(source)} disabled={sourcesLoading} type="button">
                                    {source.id ? "Save" : "Create"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>

                <div className="su-modal-actions">
                  {variablesTab === "variables" ? (
                    <>
                      <button className="su-btn-ghost" onClick={loadVariables} disabled={variablesLoading || variablesSaving}>
                        Refresh
                      </button>
                      <button className="su-btn" onClick={saveVariables} disabled={variablesSaving}>
                        {variablesSaving ? "Saving…" : "Save Variables"}
                      </button>
                    </>
                  ) : (
                    <button className="su-btn-ghost" onClick={loadSources} disabled={sourcesLoading}>
                      Refresh Sources
                    </button>
                  )}
                  <button className="su-btn-ghost" onClick={() => setVariablesOpen(false)}>
                    Close
                  </button>
                </div>
                {(variablesMsg || sourcesMsg) && (
                  <div style={{ padding: "0 16px 14px", color: (variablesMsg || sourcesMsg).toLowerCase().includes("fail") || (variablesMsg || sourcesMsg).toLowerCase().includes("invalid") || (variablesMsg || sourcesMsg).toLowerCase().includes("required") ? "crimson" : "lightgreen" }}>
                    {variablesMsg || sourcesMsg}
                  </div>
                )}
              </div>
            </div>
          )}

          {assetsOpen && (
            <div className="su-modal-wrapper" role="dialog" aria-modal="true" aria-labelledby="su-assets-title">
              <div className="su-modal-backdrop" onClick={() => setAssetsOpen(false)} />
              <div className="su-modal" style={{ width: "min(760px, 92vw)" }}>
                <div className="su-modal-header">
                  <div id="su-assets-title" className="su-modal-title">LED Assets</div>
                  <button className="su-iconbtn" aria-label="Close assets" onClick={() => setAssetsOpen(false)} title="Close">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M6 6l12 12" />
                      <path d="M18 6L6 18" />
                    </svg>
                  </button>
                </div>
                <div className="su-modal-body">
                  <div className="su-card-meta" style={{ marginBottom: 12 }}>Upload PNG icons for LED signs.</div>
                  <div className="su-controls-row" style={{ marginBottom: 12 }}>
                    <input
                      className="su-input"
                      value={assetUploadName}
                      onChange={(e) => setAssetUploadName(e.target.value)}
                      placeholder="Asset name (optional)"
                      style={{ flex: "1 1 220px", minWidth: 180 }}
                    />
                    <input
                      className="su-input"
                      type="file"
                      accept="image/png"
                      onChange={(e) => setAssetFile(e.target.files?.[0] || null)}
                      style={{ flex: "1 1 220px", minWidth: 180 }}
                    />
                    <button className="su-btn" onClick={uploadAsset} disabled={assetsLoading} type="button">
                      Upload
                    </button>
                  </div>

                  {assetsLoading && !assets.length ? (
                    <div className="su-card-meta">Loading assets…</div>
                  ) : !assets.length ? (
                    <div className="su-card-meta">No assets yet.</div>
                  ) : (
                    assets.map((asset) => {
                      const confirmDelete = confirmDeleteAssetId === asset.id;
                      return (
                        <div key={asset.id} className="su-card" style={{ marginBottom: 12, padding: 14 }}>
                          <div className="su-row" style={{ gap: 12, alignItems: "center" }}>
                            <div style={{ width: 80, height: 40, borderRadius: 8, background: "rgba(148,163,184,0.08)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", border: "1px solid rgba(148,163,184,0.16)" }}>
                              <img src={asset.url} alt={asset.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", imageRendering: "pixelated" }} />
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <input
                                className="su-input"
                                value={asset.name || ""}
                                onChange={(e) => setAssets((rows) => rows.map((row) => row.id === asset.id ? { ...row, name: e.target.value } : row))}
                                placeholder="Asset name"
                                style={{ marginBottom: 6 }}
                              />
                              <div className="su-card-meta">{asset.width}x{asset.height}</div>
                            </div>
                            <div className="su-row" style={{ gap: 8 }}>
                              <button className="su-btn-ghost" onClick={() => renameAsset(asset)} disabled={assetsLoading} type="button">
                                Rename
                              </button>
                              <button
                                className="su-btn-ghost"
                                onClick={() => (confirmDelete ? deleteAsset(asset.id) : setConfirmDeleteAssetId(asset.id))}
                                disabled={assetsLoading}
                                type="button"
                                style={confirmDelete ? { borderColor: "#7f1d1d", color: "#fecaca" } : undefined}
                              >
                                {confirmDelete ? "Confirm Delete" : "Delete"}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="su-modal-actions">
                  <button className="su-btn-ghost" onClick={loadAssets} disabled={assetsLoading}>Refresh</button>
                  <button className="su-btn-ghost" onClick={() => setAssetsOpen(false)}>Close</button>
                </div>
                {assetsMsg && (
                  <div style={{ padding: "0 16px 14px", color: assetsMsg.toLowerCase().includes("fail") || assetsMsg.toLowerCase().includes("required") ? "crimson" : "lightgreen" }}>
                    {assetsMsg}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
