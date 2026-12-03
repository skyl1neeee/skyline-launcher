import { CSSProperties, ReactNode, useRef, useState } from "react";
import { motion } from "framer-motion";

interface MagneticButtonProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  cursorMode?: "pointer" | "play";
  title?: string;
}

/**
 * Studio interactive button with liquid cursor-responsive fill sweep and zero vertical shift.
 */
export function MagneticButton({
  children,
  className = "",
  style,
  onClick,
  disabled,
  type = "button",
  cursorMode = "pointer",
  title,
}: MagneticButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [spot, setSpot] = useState({ x: 50, y: 50 });

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = ref.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    setSpot({ x: px, y: py });
  };

  return (
    <motion.button
      ref={ref}
      type={type}
      title={title}
      data-cursor={cursorMode}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => !disabled && setHovered(true)}
      onMouseMove={handleMove}
      onMouseLeave={() => setHovered(false)}
      className={`fill-studio-btn ${className}`}
      style={{
        ...style,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          zIndex: 0,
          opacity: hovered && !disabled ? 1 : 0,
          transition: "opacity 0.24s ease",
          background: `radial-gradient(circle 120px at ${spot.x}% ${spot.y}%, rgba(255, 255, 255, 0.26) 0%, rgba(var(--accent-rgb), 0.22) 48%, transparent 80%)`,
        }}
      />
      <span
        style={{
          position: "relative",
          zIndex: 1,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "inherit",
        }}
      >
        {children}
      </span>
    </motion.button>
  );
}
