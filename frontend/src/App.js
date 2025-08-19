import React from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Dashboard } from "./Dashboard";
import { EditSign } from "./EditSign";
import { DisplaySign } from "./DisplaySign";
import MobileSwitcher from "./MobileSwitcher";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/edit/:id" element={<EditSign />} />
        <Route path="/display/:id" element={<DisplaySign />} />
        <Route path="/mobile/:id" element={<MobileSwitcher />} />
      </Routes>
    </BrowserRouter>
  );
}
