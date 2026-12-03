import { useEffect, useState } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";

type CursorMode = "default" | "pointer" | "play" | "card" | "text";

interface CustomCursorProps {
  enabled: boolean;
  accentHex: string;
  spotlightRef: React.RefObject<HTMLDivElement | null>;
}

export function CustomCursor({
  enabled,
  accentHex,
  spotlightRef,
}: CustomCursorProps) {
  const [visible, setVisible] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [mode, setMode] = useState<CursorMode>("default");

  const mouseX = useMotionValue(-200);
  const mouseY = useMotionValue(-200);

  const dotX = useSpring(mouseX, { stiffness: 900, damping: 42, mass: 0.15 });
  const dotY = useSpring(mouseY, { stiffness: 900, damping: 42, mass: 0.15 });
  const ringX = useSpring(mouseX, { stiffness: 280, damping: 26, mass: 0.45 });
  const ringY = useSpring(mouseY, { stiffness: 280, damping: 26, mass: 0.45 });

  useEffect(() => {
    if (enabled) {
      document.body.classList.add("custom-cursor-active");
    } else {
      document.body.classList.remove("custom-cursor-active");
    }
    return () => {
      document.body.classList.remove("custom-cursor-active");
    };
  }, [enabled]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouseX.set(e.clientX);
      mouseY.set(e.clientY);
      if (!visible) setVisible(true);

      if (spotlightRef.current) {
        spotlightRef.current.style.setProperty("--bg-x", `${e.clientX}px`);
        spotlightRef.current.style.setProperty("--bg-y", `${e.clientY}px`);
      }

      const target = e.target as HTMLElement | null;
      if (!target) {
        setMode("default");
        return;
      }

      const customEl = target.closest("[data-cursor]") as HTMLElement | null;
      if (customEl) {
        const attr = customEl.dataset.cursor as CursorMode | undefined;
        if (attr) {
          setMode(attr);
          return;
        }
      }

      if (
        target.closest("input, textarea, select") &&
        (target as HTMLInputElement).type !== "range" &&
        (target as HTMLInputElement).type !== "checkbox" &&
        (target as HTMLInputElement).type !== "color"
      ) {
        setMode("text");
      } else if (target.closest("button, a, [role='button'], label.cursor-pointer")) {
        setMode("pointer");
      } else {
        setMode("default");
      }
    };

    const onLeave = () => setVisible(false);
    const onDown = () => setPressed(true);
    const onUp = () => setPressed(false);

    window.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("mouseleave", onLeave);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);

    return () => {
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
    };
  }, [mouseX, mouseY, spotlightRef, visible]);

  if (!enabled) return null;

  const ringSpec = {
    default: {
      size: 28,
      radius: "999px",
      borderColor: "rgba(255, 255, 255, 0.42)",
      bg: "rgba(255, 255, 255, 0.02)",
    },
    pointer: {
      size: 42,
      radius: "999px",
      borderColor: accentHex,
      bg: "rgba(255, 255, 255, 0.06)",
    },
    play: {
      size: 72,
      radius: "999px",
      borderColor: accentHex,
      bg: "rgba(255, 255, 255, 0.08)",
    },
    card: {
      size: 46,
      radius: "14px",
      borderColor: "rgba(255, 255, 255, 0.45)",
      bg: "rgba(255, 255, 255, 0.04)",
    },
    text: {
      size: 24,
      radius: "2px",
      borderColor: accentHex,
      bg: "transparent",
    },
  }[mode];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 9999,
        opacity: visible ? 1 : 0,
        transition: "opacity 0.2s ease",
      }}
    >
      <motion.div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          x: ringX,
          y: ringY,
          translateX: "-50%",
          translateY: "-50%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          willChange: "transform",
          backdropFilter: mode === "play" ? "blur(2px)" : "none",
        }}
        animate={{
          width: mode === "text" ? 2 : ringSpec.size,
          height: mode === "text" ? 24 : ringSpec.size,
          borderRadius: ringSpec.radius,
          borderWidth: mode === "text" ? 0 : 1.5,
          borderStyle: "solid",
          borderColor: ringSpec.borderColor,
          backgroundColor: mode === "text" ? accentHex : ringSpec.bg,
          scale: pressed ? 0.82 : 1,
        }}
        transition={{ type: "spring", stiffness: 360, damping: 26, mass: 0.4 }}
      >
        {mode === "play" && (
          <motion.span
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 9,
              fontWeight: 700,
              letterSpacing: "0.14em",
              color: accentHex,
            }}
          >
            PLAY
          </motion.span>
        )}
      </motion.div>

      <motion.div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          x: dotX,
          y: dotY,
          translateX: "-50%",
          translateY: "-50%",
          borderRadius: "999px",
          backgroundColor: mode === "pointer" || mode === "play" ? accentHex : "#F8FAFC",
          willChange: "transform",
        }}
        animate={{
          width: mode === "text" || mode === "play" ? 0 : 5,
          height: mode === "text" || mode === "play" ? 0 : 5,
          scale: pressed ? 1.4 : 1,
        }}
        transition={{ duration: 0.12 }}
      />
    </div>
  );
}
