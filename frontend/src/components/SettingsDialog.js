// frontend/src/components/SettingsDialog.js
import React, { useEffect, useRef } from "react";

export default function SettingsDialog({
  open,
  onClose,

  // Dashboard
  hideSearch,
  onToggleHideSearch,
  onResetSplash,

  // Editor
  followPlay,
  onToggleFollowPlay,

  // Display (NEW)
  cursorHide,
  cursorSecs,
  onToggleCursorHide,
  onChangeCursorSecs,

  // Database
  onAfterRestore,
}) {
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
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
      a.href = url; a.download = "signup_backup.db"; a.click();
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
      if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(()=>'')}`);
      alert("Restore complete.");
      onAfterRestore?.();
    } catch (err) {
      console.error(err);
      alert("Restore failed. Ensure it’s a valid SignUP .db backup.");
    }
  };

  const clampSecs = (v) => {
    const n = Math.max(1, Math.min(99, Number.isFinite(v) ? v : 3));
    return n;
  };

  return (
    <div className="su-modal-wrapper">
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

            <label className="su-toggle">
              <input
                type="checkbox"
                checked={!hideSearch}
                onChange={(e) => onToggleHideSearch?.(!e.target.checked)}
              />
              <span>Show search bar on Dashboard</span>
            </label>

            <div className="su-row" style={{ gap: 8 }}>
              <button className="su-btn-ghost" onClick={onResetSplash}>
                Reset Splash Screen
              </button>
            </div>
          </section>

          {/* Editor */}
          <section className="su-modal-section">
            <div className="su-modal-section-title">Editor</div>
            <label className="su-toggle">
              <input
                type="checkbox"
                checked={!!followPlay}
                onChange={(e) => onToggleFollowPlay?.(e.target.checked)}
              />
              <span>Editor follows Play button</span>
            </label>
          </section>

          {/* Display (NEW) */}
          <section className="su-modal-section">
            <div className="su-modal-section-title">Display</div>
            <div className="su-row" style={{ alignItems: "center", gap: 10 }}>
              <label className="su-toggle">
                <input
                  type="checkbox"
                  checked={!!cursorHide}
                  onChange={(e) => onToggleCursorHide?.(e.target.checked)}
                />
                <span>Hide cursor after</span>
              </label>
              <input
                className="su-number"
                type="number"
                inputMode="numeric"
                min={1}
                max={99}
                step={1}
                value={Math.max(1, Math.min(99, parseInt(cursorSecs ?? 3, 10) || 3))}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d]/g, "");
                  const n = clampSecs(parseInt(raw || "3", 10));
                  onChangeCursorSecs?.(n);
                }}
                onBlur={(e) => {
                  const n = clampSecs(parseInt(e.target.value || "3", 10));
                  if (String(n) !== e.target.value) e.target.value = String(n);
                  onChangeCursorSecs?.(n);
                }}
                disabled={!cursorHide}
                aria-label="Seconds of inactivity"
              />
              <span>seconds of inactivity</span>
            </div>
            <div className="su-card-meta" style={{ marginTop: 6 }}>
              Cursor instantly reappears on mouse/touch/keyboard input.
            </div>
          </section>

          {/* Database */}
          <section className="su-modal-section">
            <div className="su-modal-section-title">Database</div>
            <p className="su-card-meta" style={{ lineHeight: 1.4 }}>
              <strong style={{ color: "#fca5a5" }}>Warning:</strong> Restoring a backup will
              replace the current database and <strong>erase all current displays and signs</strong>.
              This cannot be undone.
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
