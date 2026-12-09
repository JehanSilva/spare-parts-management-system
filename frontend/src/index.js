import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { startClockSync } from "./services/clock";

const root = ReactDOM.createRoot(document.getElementById("root"));

// Sync to the server's clock (Sri Lanka time) before the first render, so the
// first POS cart, default dates and the navbar clock never come from a wrong
// device clock. A slow server only holds the page for a few seconds; the sync
// then finishes in the background.
startClockSync().finally(() => {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
