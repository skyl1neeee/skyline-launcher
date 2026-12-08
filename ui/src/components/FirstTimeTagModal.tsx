import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Sparkles, Check, AlertCircle, X } from "lucide-react";

interface FirstTimeTagModalProps {
  open: boolean;
  providerLabel: string;
  suggestedTag: string;
  onSubmitTag: (tag: string) => Promise<void>;
  onSkip?: () => void;
}

/**
 * Shown on first third-party OAuth sign-in (Ely.by / Microsoft / Offline)
 * when the provider account isn't linked to a DB profile yet.
 * Requests ONLY a unique player tag/nickname (no password or extra fields).
 */
export function FirstTimeTagModal({
  open,
  providerLabel,
  suggestedTag,
  onSubmitTag,
  onSkip,
}: FirstTimeTagModalProps) {
  const [tag, setTag] = useState(suggestedTag);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTag(suggestedTag);
      setError(null);
    }
  }, [open, suggestedTag]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tag.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) {
      setError("Тег должен содержать 3–16 символов: латиница, цифры или '_'");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmitTag(clean);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 500,
            background: "rgba(5, 7, 12, 0.72)",
            backdropFilter: "blur(10px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 320, damping: 27 }}
            className="glass-panel"
            style={{
              width: "100%",
              maxWidth: 420,
              borderRadius: 18,
              padding: 24,
              border: "1px solid rgba(var(--accent-rgb), 0.34)",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.65)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                marginBottom: 14,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 11,
                    background: "rgba(var(--accent-rgb), 0.14)",
                    border: "1px solid rgba(var(--accent-rgb), 0.32)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--accent)",
                  }}
                >
                  <Sparkles size={18} />
                </div>
                <div>
                  <div className="font-mono" style={{ fontSize: 10, color: "var(--accent)" }}>
                    ПЕРВЫЙ ВХОД · {providerLabel.toUpperCase()}
                  </div>
                  <h2
                    className="font-display"
                    style={{ margin: "2px 0 0", fontSize: 17, fontWeight: 700 }}
                  >
                    Задайте уникальный никнейм (тег)
                  </h2>
                </div>
              </div>

              {onSkip && (
                <button
                  type="button"
                  onClick={onSkip}
                  className="win-btn"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 8,
                    border: "none",
                    background: "rgba(255,255,255,0.05)",
                    color: "var(--text-secondary)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                  title="Отложить"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <p
              style={{
                margin: "0 0 16px",
                fontSize: 13,
                lineHeight: 1.5,
                color: "var(--text-secondary)",
              }}
            >
              Пароль и лишние данные не нужны. Укажите только уникальный тег, по которому
              друзья смогут находить вас в базе данных и приглашать в совместную игру.
            </p>

            <form
              onSubmit={handleSubmit}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <input
                className="studio-input"
                autoFocus
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="Уникальный тег (3–16 лат. символов)"
                maxLength={16}
              />

              {error && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12,
                    color: "#FDA4AF",
                  }}
                >
                  <AlertCircle size={14} />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="studio-btn studio-btn-jade"
                style={{ width: "100%", padding: "11px 16px", fontSize: 13.5 }}
              >
                <Check size={15} />
                {busy ? "Создание профиля..." : "Сохранить тег и войти"}
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
