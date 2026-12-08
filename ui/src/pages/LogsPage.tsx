import { useEffect, useRef, useState } from "react";
import { Copy, Trash2, Search } from "lucide-react";
import { SpotlightCard } from "../components/SpotlightCard";

interface LogsPageProps {
  logs: string[];
  isLaunching: boolean;
  launchStage: string;
  launchProgress: { label: string; current: number; total: number } | null;
  onClear: () => void;
  onToast: (msg: string) => void;
}

export function LogsPage({
  logs,
  isLaunching,
  launchStage,
  launchProgress,
  onClear,
  onToast,
}: LogsPageProps) {
  const [filterMode, setFilterMode] = useState<"all" | "launcher" | "errors">("all");
  const [query, setQuery] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (autoScroll) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs.length, autoScroll]);

  const visibleLogs = logs.filter((line) => {
    if (filterMode === "launcher" && !line.startsWith("[Лаунчер]") && !line.startsWith("===")) {
      return false;
    }
    if (
      filterMode === "errors" &&
      !line.includes("[ОШИБКА]") &&
      !line.includes("[STDERR]") &&
      !line.includes("ERROR") &&
      !line.includes("Exception")
    ) {
      return false;
    }
    if (query.trim() && !line.toLowerCase().includes(query.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(visibleLogs.join("\n"));
      onToast("Логи скопированы");
    } catch {
      onToast("Не удалось скопировать логи");
    }
  };

  const pct =
    launchProgress && launchProgress.total > 0
      ? Math.round((launchProgress.current / launchProgress.total) * 100)
      : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, height: "100%" }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <div className="page-kicker">RUNTIME TELEMETRY</div>
          <h1 className="page-title">Консоль и прогресс загрузки</h1>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12.5,
              color: "var(--text-secondary)",
              marginRight: 6,
            }}
          >
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
            />
            Автопрокрутка
          </label>
          <button className="studio-btn" onClick={copyAll}>
            <Copy size={14} />
            Копировать
          </button>
          <button className="studio-btn studio-btn-danger" onClick={onClear}>
            <Trash2 size={14} />
            Очистить
          </button>
        </div>
      </div>

      {/* Live Download / Launch Banner */}
      {(isLaunching || launchStage) && (
        <SpotlightCard style={{ padding: "12px 16px", borderRadius: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
            <span style={{ color: "#E2E8F0", fontWeight: 500 }}>
              {launchProgress ? launchProgress.label : launchStage}
            </span>
            {pct !== null && (
              <span className="font-mono" style={{ color: "var(--accent)" }}>
                {launchProgress?.current} / {launchProgress?.total} ({pct}%)
              </span>
            )}
          </div>
          {pct !== null && (
            <div
              style={{
                height: 5,
                borderRadius: 999,
                background: "rgba(255,255,255,0.08)",
                marginTop: 8,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: "100%",
                  background: "linear-gradient(90deg, var(--accent), #38BDF8)",
                  transition: "width 0.2s ease",
                }}
              />
            </div>
          )}
        </SpotlightCard>
      )}

      {/* Filter Toolbar */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div className="studio-tabs-pill">
          {(
            [
              { id: "all", label: "Все" },
              { id: "launcher", label: "Лаунчер" },
              { id: "errors", label: "Ошибки" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              className={`studio-tab-item ${filterMode === f.id ? "active" : ""}`}
              onClick={() => setFilterMode(f.id)}
              style={{ padding: "6px 12px", fontSize: 12 }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div style={{ flex: 1, position: "relative" }}>
          <Search
            size={14}
            color="#64748B"
            style={{ position: "absolute", left: 11, top: 11, pointerEvents: "none" }}
          />
          <input
            className="studio-input"
            style={{ paddingLeft: 32, paddingTop: 7, paddingBottom: 7 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по логам..."
          />
        </div>
      </div>

      {/* Terminal Output */}
      <div
        className="glass-panel selectable font-mono"
        style={{
          flex: 1,
          overflowY: "auto",
          borderRadius: 16,
          padding: 16,
          background: "rgba(5, 7, 12, 0.85)",
          fontSize: 12,
          lineHeight: 1.55,
        }}
      >
        {visibleLogs.map((line, i) => {
          const isErr =
            line.includes("[ОШИБКА]") ||
            line.includes("[STDERR]") ||
            line.includes("ERROR") ||
            line.includes("Exception");
          const isLauncher = line.startsWith("[Лаунчер]") || line.startsWith("===");
          return (
            <div
              key={i}
              className="selectable"
              style={{
                color: isErr ? "#FDA4AF" : isLauncher ? "#7DD3FC" : "#CBD5E1",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {line}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
