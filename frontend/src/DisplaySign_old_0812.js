import React, { useEffect, useState, useRef } from "react";
import { useParams } from "react-router-dom";
import io from "socket.io-client";

const socket = io();

function getFontSize(message) {
  // Optionally, use font-size in rich text; fallback to this if not present.
  return undefined;
}

export function DisplaySign() {
  const { id } = useParams();
  const [sign, setSign] = useState({
    message: "",
    textColor: "#fff",
    bgColor: "#111",
    fontFamily: "sans-serif",
    name: ""
  });
  const [isFull, setIsFull] = useState(false);
  const displayRef = useRef(null);

  useEffect(() => {
    fetch(`/api/sign/${id}`)
      .then((res) => res.json())
      .then((data) => setSign(data));
    const onUpdate = (data) => {
      if (data.id === id) setSign(data);
    };
    socket.on("sign_update", onUpdate);
    return () => socket.off("sign_update", onUpdate);
  }, [id]);

  // Dynamic page title
  useEffect(() => {
    document.title = sign && sign.name ? `SignUP Viewer - ${sign.name}` : "SignUP Viewer";
  }, [sign]);

  // Fullscreen logic using native API
  useEffect(() => {
    function onFullChange() {
      const isNowFull =
        document.fullscreenElement === displayRef.current;
      setIsFull(isNowFull);
    }
    document.addEventListener("fullscreenchange", onFullChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullChange);
  }, []);

  function goFullScreen() {
    if (displayRef.current && displayRef.current.requestFullscreen) {
      displayRef.current.requestFullscreen();
    }
  }

  // Only show "Go Fullscreen" button if not already in fullscreen
  return (
    <div
      ref={displayRef}
      style={{
        minHeight: "100vh",
        background: sign.bgColor,
        color: sign.textColor,
        fontFamily: sign.fontFamily,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        margin: 0,
        transition: "background 0.5s",
      }}
    >
      <div
        style={{
          width: "96vw",
          minHeight: "80vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span
          style={{
            fontWeight: 700,
            textAlign: "center",
            wordBreak: "break-word",
            width: "100%",
            lineHeight: 1.1,
            letterSpacing: "1px",
            fontSize: getFontSize(sign.message) || undefined
          }}
          dangerouslySetInnerHTML={{ __html: sign.message || "" }}
        />
      </div>
      {!isFull && (
        <button
          onClick={goFullScreen}
          style={{
            position: "fixed",
            bottom: 36,
            right: 36,
            fontSize: 22,
            padding: "12px 30px",
            background: "#222",
            color: "#fff",
            border: "2px solid #fff",
            borderRadius: 12,
            opacity: 0.8,
            zIndex: 999,
            cursor: "pointer",
          }}
        >
          Go Fullscreen
        </button>
      )}
    </div>
  );
}
