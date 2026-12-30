import React, { useState } from "react";

export default function SourceDefinitionImport({ onInstalled }) {
  const [definition, setDefinition] = useState(null);
  const [values, setValues] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function select(event) {
    const file = event.target.files[0];
    setDefinition(null);
    setValues(null);
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 65536) throw new Error("Choose a definition smaller than 64 KB.");
      const parsed = JSON.parse(await file.text());
      if (typeof parsed?.url !== "string" || typeof parsed?.name !== "string") throw new Error("The definition needs a name and URL.");
      setDefinition(parsed);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const endpoint = values ? "/api/variable-sources" : "/api/source-definitions/preview";
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(definition) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Request failed");
      if (values) onInstalled();
      else setValues(data.values);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <div>
    <p><a href="/source-definition.json" download>Download example definition</a></p>
    <label>Definition file <input disabled={busy} type="file" accept=".json,application/json" onChange={select} /></label>
    {definition && <div>
      <p><strong>{definition.name}</strong><br />{definition.url}</p>
      {values && <ul>{values.map(row => <li key={row.key}><code>{"{{" + row.key + "}}"}</code> — {row.value}</li>)}</ul>}
      <button type="button" className="su-btn" disabled={busy} onClick={submit}>{busy ? "Working…" : values ? "Enable source" : "Preview live values"}</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
