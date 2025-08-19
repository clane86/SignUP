import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import io from "socket.io-client";
import ReactQuill from "react-quill";
import "./quill.snow.css"; // Your locally stored Quill theme CSS

const socket = io();

export function EditSign() {
  const { id } = useParams();
  const [sign, setSign] = useState(null);
  const [message, setMessage] = useState("");
  const navigate = useNavigate();

  // Log route param
  console.log("Editor loaded for sign:", id);

  useEffect(() => {
    fetch(`/api/sign/${id}`)
      .then(res => res.json())
      .then(data => {
        console.log("Fetched sign data:", data);
        setSign(data);
        setMessage(data.message || "");
      })
      .catch(err => {
        console.error("Error fetching sign:", err);
      });

    const onUpdate = (data) => {
      if (data.id === id) {
        console.log("Received sign update:", data);
        setSign(data);
        setMessage(data.message || "");
      }
    };

    socket.on("sign_update", onUpdate);
    return () => socket.off("sign_update", onUpdate);
  }, [id]);

  const updateSign = (e) => {
    e.preventDefault();
    console.log("Submitting sign update:", message);
    fetch(`/api/sign/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
  };

  if (!sign) return <div style={{ padding: 40 }}>Loading sign...</div>;
  if (!sign.name) return <div style={{ padding: 40 }}>Sign not found.</div>;

  return (
    <div style={{ padding: 32, textAlign: "center", fontFamily: "sans-serif" }}>
      <h2>Edit Sign: {sign.name}</h2>

      <form onSubmit={updateSign} style={{ marginTop: 24 }}>
        <div style={{ border: "2px dashed red", marginBottom: 24, padding: 8 }}>
          <ReactQuill
            value={message}
            onChange={setMessage}
            theme="snow"
            preserveWhitespace={true}
          />
        </div>

        <button type="submit" style={{ fontSize: 18, padding: "10px 22px" }}>
          Update
        </button>
      </form>

      <button onClick={() => navigate("/")} style={{ marginTop: 24, fontSize: 14 }}>
        Back to Dashboard
      </button>
    </div>
  );
}
