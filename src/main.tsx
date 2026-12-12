import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

if ("__TAURI_INTERNALS__" in window) document.documentElement.classList.add("desktop");
createRoot(document.getElementById("root")!).render(<App />);
