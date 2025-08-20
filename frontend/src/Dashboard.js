// frontend/src/Dashboard.js
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./ui.css";

export function Dashboard() {
  const [displays, setDisplays] = useState({});
  const [newName, setNewName] = useState("");
  const [query, setQuery] = useState("");
  const fileRef = useRef(null);

  useEffect(() => { document.title = "SignUP Dashboard"; }, []);

  const fetchDisplays = () => {
    fetch("/api/displays")
      .then((res) => res.json())
      .then((data) => setDisplays(data))
      .catch((e) => console.error("fetchDisplays failed:", e));
  };

  useEffect(() => { fetchDisplays(); }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const entries = Object.entries(displays);
    const sorted = entries.sort(([, a], [, b]) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!q) return sorted;
    return sorted.filter(([, d]) => d.name.toLowerCase().includes(q));
  }, [displays, query]);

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

  const downloadBackup = async () => {
    try {
      const r = await fetch("/api/backup");
      if (!r.ok) throw new Error(`Backup failed: ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "signup_backup.db";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
      alert("Backup failed.");
    }
  };

  const triggerRestorePicker = () => {
    if (fileRef.current) fileRef.current.click();
  };

  const onRestoreFilePicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // reset picker so selecting same file twice still triggers
    if (!file) return;

    const ok = window.confirm(
      "⚠️ Restore will REPLACE the current database (all displays & signs) and cannot be undone.\n\nProceed?"
    );
    if (!ok) return;

    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/restore", {
        method: "POST",
        body: form,
      });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${t}`);
      }
      alert("Restore complete.");
      fetchDisplays();
    } catch (err) {
      console.error(err);
      alert("Restore failed. Ensure the file is a valid SignUP SQLite backup (.db).");
    }
  };

  return (
    <div className="su-page">
      <div className="su-container">
        <div className="su-header">
          <div className="su-title">SignUP Dashboard</div>
          <div className="su-toolbar">
            <input
              className="su-input"
              style={{ minWidth: 220 }}
              placeholder="Search displays…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="su-btn su-btn-blue" onClick={fetchDisplays}>Refresh</button>
            <button className="su-btn" onClick={downloadBackup}>Download Backup</button>
            {/* NEW: Restore Backup */}
            <button
              className="su-btn-ghost"
              onClick={triggerRestorePicker}
              title="Restore from a .db backup (replaces all current data)"
            >
              Restore Backup
            </button>
            <input
              type="file"
              ref={fileRef}
              accept=".db,application/octet-stream"
              style={{ display: "none" }}
              onChange={onRestoreFilePicked}
            />
          </div>
        </div>

        {/* Create new display */}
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

        {/* Cards */}
        {filtered.length === 0 ? (
          <p style={{ color: "var(--ink-dim)" }}>No displays found.</p>
        ) : (
          <div className="su-grid">
            {filtered.map(([id, d]) => (
              <div key={id} className="su-card">
                <div className="su-card-name">{d.name}</div>
                <div className="su-card-meta">
                  Active Sign: {d.activeSignId ? d.activeSignId.slice(0, 6) + "…" : "—"}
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
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
