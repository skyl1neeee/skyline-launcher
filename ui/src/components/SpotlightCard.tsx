import { useRef } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  tilt?: boolean;
  spotlight?: boolean;
  onClick?: () => void;
  cursorMode?: "card" | "pointer" | "default";
}

export function SpotlightCard({
  children,
  className = "",
  style,
  tilt = false,
  spotlight = true,
  onClick,
  cursorMode = "card",
}: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 220, damping: 24 });
  const sry = useSpring(ry, { stiffness: 220, damping: 24 });

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (spotlight) {
      el.style.setProperty("--mx", `${x}px`);
      el.style.setProperty("--my", `${y}px`);
    }

    if (tilt && rect.width > 0 && rect.height > 0) {
      const px = (x / rect.width - 0.5) * 2;
      const py = (y / rect.height - 0.5) * 2;
      rx.set(-py * 2.8);
      ry.set(px * 2.8);
    }
  };

  const handleLeave = () => {
    rx.set(0);
    ry.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      onClick={onClick}
      data-cursor={onClick ? "pointer" : cursorMode}
      className={`spotlight-card ${!spotlight ? "no-spotlight" : ""} ${className}`}
      style={{
        borderRadius: "var(--card-radius)",
        transformPerspective: tilt ? 1100 : undefined,
        rotateX: tilt ? srx : undefined,
        rotateY: tilt ? sry : undefined,
        ...style,
      }}
    >
      {children}
    </motion.div>
  );
}
