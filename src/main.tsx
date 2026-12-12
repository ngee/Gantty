import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { platformOf } from "./platform";

if ("__TAURI_INTERNALS__" in window) document.documentElement.classList.add("desktop");
document.documentElement.classList.add(platformOf(navigator.userAgent));   // "mac", "win" or "other"
createRoot(document.getElementById("root")!).render(<App />);
