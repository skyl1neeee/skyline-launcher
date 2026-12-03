import { Component, StrictMode } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/theme.css";
import { App } from "./App";

class RootBoundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { err: e?.stack || e?.message || String(e) };
  }
  componentDidCatch(e: Error, info: ErrorInfo) {
    console.error("Skyline Launcher root error:", e, info);
  }
  render() {
    if (this.state.err) {
      return (
        <div style={{ padding: 32, color: "#FDA4AF", fontFamily: "monospace", whiteSpace: "pre-wrap" }}>
          <h2>Skyline Launcher — Ошибка интерфейса</h2>
          <p>{this.state.err}</p>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootBoundary>
      <App />
    </RootBoundary>
  </StrictMode>
);
