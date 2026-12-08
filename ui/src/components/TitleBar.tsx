import { useState } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { api } from "../api";
import type { Instance } from "../types";

interface TitleBarProps {
  activeInstance: Instance | null;
  isLaunching: boolean;
  launchStage: string;
}

export function TitleBar({
  activeInstance,
  isLaunching,
  launchStage,
}: TitleBarProps) {
  const [maximized, setMaximized] = useState(false);

  const handleMaximize = async () => {
    try {
      const next = await api.windowToggleMaximize();
      setMaximized(next);
    } catch {
      // ignore
    }
  };

  return (
    <header
      data-tauri-drag-region
      style={{
        height: 46,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 14px 0 18px",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
        background: "rgba(12, 15, 22, 0.88)",
        backdropFilter: "blur(16px)",
        position: "relative",
        zIndex: 50,
        flexShrink: 0,
      }}
    >
      {/* Left: Minimal Typographic Brand */}
      <div
        data-tauri-drag-region
        style={{ display: "flex", alignItems: "center", gap: 9 }}
      >
        <span
          data-tauri-drag-region
          className="font-display"
          style={{
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: "0.08em",
            color: "#F1F5F9",
          }}
        >
          SKYLINE
        </span>
        <span
          data-tauri-drag-region
          className="font-mono"
          style={{
            fontSize: 10,
            padding: "2px 8px",
            borderRadius: 999,
            background: "rgba(255, 255, 255, 0.05)",
            color: "var(--text-secondary)",
            border: "1px solid rgba(255, 255, 255, 0.09)",
            letterSpacing: "0.06em",
          }}
        >
          LAUNCHER
        </span>
      </div>

      {/* Center: Live Telemetry Pill */}
      <div
        data-tauri-drag-region
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 11.5,
          color: "var(--text-secondary)",
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: isLaunching ? "var(--accent)" : "#38BDF8",
            boxShadow: isLaunching
              ? "0 0 10px rgba(var(--accent-rgb), 0.9)"
              : "0 0 8px rgba(56, 189, 248, 0.6)",
          }}
        />
        <span className="font-mono" style={{ fontSize: 11 }}>
          {isLaunching
            ? launchStage || "Подготовка запуска..."
            : activeInstance
            ? `${activeInstance.name} • ${activeInstance.mc_version} (${activeInstance.loader})`
            : "Выберите сборку"}
        </span>
      </div>

      {/* Right: Window Chrome */}
      <div
        style={{ display: "flex", alignItems: "center", gap: 4 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          onClick={() => api.windowMinimize()}
          title="Свернуть"
          className="win-btn"
          style={winBtnStyle}
        >
          <Minus size={14} />
        </button>
        <button
          onClick={handleMaximize}
          title={maximized ? "Восстановить" : "Развернуть"}
          className="win-btn"
          style={winBtnStyle}
        >
          {maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button
          onClick={() => api.windowClose()}
          title="Закрыть"
          style={{ ...winBtnStyle, color: "#FDA4AF" }}
          className="win-btn-close"
        >
          <X size={15} />
        </button>
      </div>
    </header>
  );
}

const winBtnStyle: React.CSSProperties = {
  width: 32,
  height: 28,
  borderRadius: 8,
  border: "none",
  background: "transparent",
  color: "#A2AEBF",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background 0.15s ease, color 0.15s ease",
};
