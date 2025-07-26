import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import io from "socket.io-client";
import ReactQuill from "react-quill";
import "./quill.snow.css"; // Local copy of theme CSS

const socket = io();

const fontFamilies = [
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui"
];

export function EditSign() {
  const { id } = useParams();
  const [sign, setSign] = useState(null);
  const [message, setMessage] = useState("");
  const [textColor, setTextColor] = useState("#fff");
  const [bgColor, setBgColor] = useState("#111");
  const [fontFamily, setFontFamily] = useState("sans-serif");
  const navigate = useNavigate();

  useEffect(() => {
    fetch(`/api/sign/${id}`)
      .then(res => res.json())
      .then(data => {
        setSign(data);
        setMessage(data.message || "");
        setTextColor(data.textColor || "#fff");
        setBgColor(data.bgColor || "#111");
        setFontFamily(data.fontFamily || "sans-serif");
      });

    const onUpdate = (data) => {
      if (data.id === id) setSign(data);
    };

    socket.on("sign_update", onUpdate);
    return () => socket.off("sign_update", onUpdate);
  }, [id]);

  useEffect(() => {
    if (sign?.name) {
      document.title = `SignUP Editor - ${sign.name}`;
    }
  }, [sign]);

  const updateSign = (e) => {
    e.preventDefault();
    fetch(`/api/sign/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, textColor, bgColor, fontFamily }),
    });
  };

  if (!sign || !sign.name) return <div style={{ padding: 40 }}>Sign not found.</div>;

  return (
    <div style={{ padding: 32, textAlign: "center", fontFamily: "sans-serif" }}>
      <h2>Edit Sign: {sign.name}</h2>
      <form onSubmit={updateSign} style={{ marginTop: 24, maxWidth: 700, margin: "auto" }}>
        <div style={{ marginBottom: 16 }}>
          <label style={{ marginRight: 16 }}>Text Color:</label>
          <input type="color" value={textColor} onChange={e => setTextColor(e.target.value)} />
          <label style={{ marginLeft: 32, marginRight: 16 }}>Background:</label>
          <input type="color" value={bgColor} onChange={e => setBgColor(e.target.value)} />
          <label style={{ marginLeft: 32, marginRight: 16 }}>Font:</label>
          <select
            value={fontFamily}
            onChange={e => setFontFamily(e.target.value)}
            style={{ fontSize: 16, padding: 4 }}
          >
            {fontFamilies.map(f => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </div>
        <ReactQuill
          value={message}
          onChange={setMessage}
          modules={{
            toolbar: [
              [{ header: [1, 2, 3, false] }],
              ['bold', 'italic', 'underline', 'strike'],
              [{ color: [] }, { background: [] }],
              [{ align: [] }],
              [{ font: [] }],
              ['clean'],
            ]
          }}
          style={{ height: 200, marginBottom: 20, background: "#fff" }}
        />
        <button type="submit" style={{ fontSize: 22, marginLeft: 8, padding: "10px 22px" }}>
          Update
        </button>
      </form>
      <button onClick={() => navigate("/")} style={{ marginTop: 24, fontSize: 16 }}>
        Back to Dashboard
      </button>
      <div style={{ fontSize: 12, margin: 18 }}>
        Last updated: {sign.updatedAt && new Date(sign.updatedAt).toLocaleString()}
      </div>
    </div>
  );
}
