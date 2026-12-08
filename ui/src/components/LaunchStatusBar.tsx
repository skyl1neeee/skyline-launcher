import { motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Loader2, Terminal, X } from "lucide-react";

export type LaunchUiStatus = "idle" | "launching" | "running" | "success" | "error";

interface LaunchStatusBarProps {
  variant: "inline" | "docked";
  isLaunching: boolean;
  launchStage: string;
  launchProgress: { label: string; current: number; total: number } | null;
  launchPercent: number;
  elapsedSec: number;
  status: LaunchUiStatus;
  instanceName: string;
  onOpenLogs: () => void;
  onDismiss?: () => void;
}

const PHASES = ["Подготовка", "Файлы", "Оформление", "Движок", "Запуск"] as const;

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function LaunchStatusBar({
  variant,
  isLaunching,
  launchStage,
  launchProgress,
  launchPercent,
  elapsedSec,
  status,
  instanceName,
  onOpenLogs,
  onDismiss,
}: LaunchStatusBarProps) {
  const pct =
    launchProgress && launchProgress.total > 0
      ? Math.max(4, Math.min(100, Math.round((launchProgress.current / launchProgress.total) * 100)))
      : Math.max(0, Math.min(100, Math.round(launchPercent)));

  const activePhaseIdx =
    status === "success" || status === "running" || pct >= 95
      ? 4
      : pct >= 72
      ? 3
      : pct >= 52
      ? 2
      : pct >= 24
      ? 1
      : 0;

  const isError = status === "error";
  const isSuccess = status === "success";
  const isRunning = status === "running";

  const borderColor = isError
    ? "rgba(251, 113, 133, 0.45)"
    : isSuccess || isRunning
    ? "rgba(52, 211, 153, 0.38)"
    : "rgba(var(--accent-rgb), 0.34)";

  const titleText = launchProgress
    ? `${launchProgress.label} (${launchProgress.current}/${launchProgress.total})`
    : launchStage || (isLaunching ? "Запуск сборки..." : "Готово");

  return (
    <div
      className={variant === "docked" ? "glass-panel" : undefined}
      style={
        variant === "docked"
          ? {
              position: "fixed",
              left: 248,
              right: 26,
              bottom: 16,
              zIndex: 150,
              padding: "11px 16px",
              borderRadius: 15,
              border: `1px solid ${borderColor}`,
              background: "rgba(12, 16, 25, 0.92)",
              boxShadow: "0 16px 40px rgba(0, 0, 0, 0.55)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }
          : {
              marginBottom: 14,
              padding: "12px 15px",
              borderRadius: 15,
              background: "rgba(9, 12, 19, 0.78)",
              border: `1px solid ${borderColor}`,
              display: "flex",
              flexDirection: "column",
              gap: 9,
            }
      }
    >
      {/* Top row: icon, stage text, timer, percentage, console button */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0, flex: 1 }}>
          {isError ? (
            <AlertCircle size={16} color="#FB7185" style={{ flexShrink: 0 }} />
          ) : isSuccess ? (
            <CheckCircle2 size={16} color="#34D399" style={{ flexShrink: 0 }} />
          ) : isRunning ? (
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: "#34D399",
                boxShadow: "0 0 10px rgba(52, 211, 153, 0.85)",
                flexShrink: 0,
              }}
            />
          ) : (
            <Loader2 size={15} className="spin" color="var(--accent)" style={{ flexShrink: 0 }} />
          )}

          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: isError ? "#FECDD3" : "#F1F5F9",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {titleText}
            </div>
            {variant === "docked" && (
              <div className="font-mono" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                {instanceName}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <span
            className="font-mono"
            style={{
              fontSize: 11,
              padding: "2px 8px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.05)",
              color: "var(--text-secondary)",
            }}
          >
            {formatElapsed(elapsedSec)}
          </span>

          <span
            className="font-mono"
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              color: isError ? "#FDA4AF" : isRunning || isSuccess ? "#34D399" : "var(--accent)",
              minWidth: 36,
              textAlign: "right",
            }}
          >
            {pct}%
          </span>

          <button
            type="button"
            className="studio-btn"
            style={{ padding: "4px 9px", fontSize: 11.5 }}
            onClick={onOpenLogs}
          >
            <Terminal size={12} />
            Консоль
          </button>

          {onDismiss && !isLaunching && (
            <button
              type="button"
              aria-label="Скрыть статус запуска"
              onClick={onDismiss}
              style={{
                background: "none",
                border: "none",
                color: "var(--text-muted)",
                cursor: "pointer",
                padding: 2,
                display: "inline-flex",
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Animated Progress Track */}
      <div
        style={{
          height: 6,
          borderRadius: 999,
          background: "rgba(255, 255, 255, 0.08)",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <motion.div
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 180, damping: 24 }}
          style={{
            height: "100%",
            borderRadius: 999,
            background: isError
              ? "linear-gradient(90deg, #FB7185, #F43F5E)"
              : isRunning || isSuccess
              ? "linear-gradient(90deg, #34D399, var(--accent))"
              : "linear-gradient(90deg, var(--accent), var(--accent-2))",
            boxShadow: isError
              ? "0 0 12px rgba(251, 113, 133, 0.5)"
              : "0 0 12px rgba(var(--accent-rgb), 0.45)",
          }}
        />
      </div>

      {/* 5-step phase breadcrumbs */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        {PHASES.map((label, idx) => {
          const done = !isError && (idx < activePhaseIdx || (isSuccess && idx === 4));
          const current = !isError && idx === activePhaseIdx && !isSuccess;
          return (
            <div
              key={label}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 10.5,
                fontFamily: "var(--font-mono)",
                color: done
                  ? "#34D399"
                  : current
                  ? "var(--accent)"
                  : "var(--text-muted)",
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: done
                    ? "#34D399"
                    : current
                    ? "var(--accent)"
                    : "rgba(255,255,255,0.16)",
                  boxShadow: current ? "0 0 8px var(--accent)" : "none",
                }}
              />
              <span>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
