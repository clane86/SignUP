// frontend/src/components/SettingsDialog.js
import React, { useEffect, useRef } from "react";

export default function SettingsDialog({
  open,
  onClose,

  // Editor pref
  followPlay,
  onToggleFollowPlay,

  // Dashboard prefs
  hideSearch,
  onToggleHideSearch,

  // Hooks
  onAfterRestore,  // optional: refresh caller after restore
  onResetSplash,   // optional: show splash again
}) {
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const downloadBackup = async () => {
    try {
      const r = await fetch("/api/backup");
      if (!r.ok) throw new Error(`Backup failed: ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "signup_backup.db";
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
      alert("Backup failed.");
    }
  };

  const onPickRestore = () => fileRef.current?.click();

  const onRestorePicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const ok = window.confirm(
      "⚠️ Restoring a database will ERASE all current displays and signs.\nThis cannot be undone.\n\nProceed?"
    );
    if (!ok) return;

    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/restore", { method: "POST", body: form });
      if (!r.ok) {
        const t = await r.text().catch(() => "");
        throw new Error(`${r.status} ${t}`);
      }
      alert("Restore complete.");
      onAfterRestore?.();
    } catch (err) {
      console.error(err);
      alert("Restore failed. Ensure it’s a valid SignUP .db backup.");
    }
  };

  const disabledStyle = { opacity: 0.6, pointerEvents: "none" };

  return (
    <div className="su-modal-wrapper">
      {/* click outside closes */}
      <div className="su-modal-backdrop" onClick={onClose} />
      <div className="su-modal" role="dialog" aria-modal="true" aria-labelledby="su-settings-title">
        <div className="su-modal-header">
          <div className="su-brandline">
            <img src="/logo.png" alt="SignUP logo" className="su-logo" style={{ height: 28 }} />
            <div id="su-settings-title" className="su-modal-title">SignUP Settings</div>
          </div>
          <button className="su-iconbtn" aria-label="Close settings" onClick={onClose}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <div className="su-modal-body">
          {/* Dashboard */}
          <section className="su-modal-section">
            <div className="su-modal-section-title">Dashboard</div>

            <label className="su-toggle" style={!onToggleHideSearch ? disabledStyle : undefined}>
              <input
                type="checkbox"
                checked={!hideSearch}               // checked = show
                onChange={(e) => onToggleHideSearch?.(!e.target.checked ? true : false)}
              />
              <span>Show search bar on Dashboard</span>
            </label>

            <div className="su-row" style={{ gap: 8 }}>
              <button
                className="su-btn-ghost"
                onClick={onResetSplash}
                disabled={!onResetSplash}
                title="Show the splash again"
                style={!onResetSplash ? disabledStyle : undefined}
              >
                Reset Splash Screen
              </button>
            </div>
          </section>

          {/* Editor */}
          <section className="su-modal-section">
            <div className="su-modal-section-title">Editor</div>
            <label className="su-toggle" style={!onToggleFollowPlay ? disabledStyle : undefined}>
              <input
                type="checkbox"
                checked={!!followPlay}
                onChange={(e) => onToggleFollowPlay?.(e.target.checked)}
              />
              <span>Editor follows Play button</span>
            </label>
          </section>

          {/* Database */}
          <section className="su-modal-section">
            <div className="su-modal-section-title">Database</div>
            <p className="su-card-meta" style={{ lineHeight: 1.4 }}>
              <strong style={{ color: "#fca5a5" }}>Warning:</strong> Restoring a backup will replace the
              current database and <strong>erase all current displays and signs</strong>. This cannot be
              undone.
            </p>
            <div className="su-row">
              <button className="su-btn" onClick={downloadBackup}>Download Backup</button>
              <button className="su-btn-ghost" onClick={onPickRestore}>Restore Backup…</button>
              <input
                ref={fileRef}
                type="file"
                accept=".db,application/octet-stream"
                style={{ display: "none" }}
                onChange={onRestorePicked}
              />
            </div>
          </section>
        </div>

        <div className="su-modal-actions">
          <button className="su-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
