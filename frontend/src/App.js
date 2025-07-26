import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { DisplaySign } from "./DisplaySign";
import { EditSign } from "./EditSign";
import { Dashboard } from "./Dashboard";

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/display/:id" element={<DisplaySign />} />
        <Route path="/edit/:id" element={<EditSign />} />
      </Routes>
    </Router>
  );
}

export default App;
