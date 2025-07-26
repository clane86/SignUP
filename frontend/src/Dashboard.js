import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

export function Dashboard() {
  const [signs, setSigns] = useState({});
  const [newName, setNewName] = useState("");
  const navigate = useNavigate();

  const fetchSigns = () => {
    fetch("/api/signs")
      .then(res => res.json())
      .then(data => setSigns(data));
  };

  useEffect(() => {
    fetchSigns();
  }, []);

  const addSign = () => {
    fetch("/api/signs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName })
    }).then(() => {
      setNewName("");
      fetchSigns();
    });
  };

  const renameSign = (id) => {
    const name = prompt("Enter new name:");
    if (!name) return;
    fetch(`/api/signs/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name })
    }).then(fetchSigns);
  };

  const deleteSign = (id) => {
    if (!window.confirm("Are you sure?")) return;
    fetch(`/api/signs/${id}`, { method: "DELETE" }).then(fetchSigns);
  };

  return (
    <div style={{ padding: 32, fontFamily: "sans-serif" }}>
      <h2>SignUP Dashboard</h2>
      <h3 style={{ color: "red" }}>✅ You’re looking at the new dashboard build</h3>

      <div style={{ marginBottom: 24 }}>
        <input
          value={newName}
          onChange={e => setNewName(e.target.value)}
          placeholder="New sign name"
          style={{ fontSize: 18, padding: 8, width: "60%" }}
        />
        <button onClick={addSign} style={{ marginLeft: 8, fontSize: 18 }}>
          Add Sign
        </button>
      </div>
      {Object.entries(signs).length === 0 && <p>No signs found.</p>}
      {Object.entries(signs).map(([id, sign]) => (
        <div key={id} style={{ padding: 12, borderBottom: "1px solid #ccc" }}>
          <strong>{sign.name}</strong> &nbsp;
          <button onClick={() => navigate(`/display/${id}`)}>Display</button>
          <button onClick={() => navigate(`/edit/${id}`)} style={{ marginLeft: 8 }}>Edit</button>
          <button onClick={() => renameSign(id)} style={{ marginLeft: 8 }}>Rename</button>
          <button onClick={() => deleteSign(id)} style={{ marginLeft: 8, color: "red" }}>Delete</button>
        </div>
      ))}
    </div>
  );
}
