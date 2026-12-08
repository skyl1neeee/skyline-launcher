import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { circularDeckOffset, wrapDeckIndex } from "../utils/skinPresets";

export interface SwipeDeckCardItem {
  id: string;
  brandLabel: string;
  title: string;
  subtitle: string;
  accentColor: string;
  accentGlow: string;
  headerGradient: string;
  brandIcon: ReactNode;
  medallionIcon: ReactNode;
  renderContent: () => ReactNode;
  renderFooter?: () => ReactNode;
}

interface SwipeCardDeckProps {
  cards: SwipeDeckCardItem[];
  activeIndex?: number;
  onChangeIndex?: (nextIndex: number) => void;
}

/**
 * Swipeable & pageable card carousel inspired by Photo 3's tall centered card
 * anatomy (curved dark header banner, floating circular glowing medallion badge,
 * centered title/subtitle, pagination dots directly beneath, rounded pill inputs,
 * gradient CTA, and footer mode link), elevated into Skyline's Obsidian +
 * dynamic accent glass design with clickable 3D side peek cards.
 */
export function SwipeCardDeck({
  cards,
  activeIndex: controlledIndex,
  onChangeIndex,
}: SwipeCardDeckProps) {
  const [internalIndex, setInternalIndex] = useState(0);
  const activeIndex =
    controlledIndex !== undefined
      ? wrapDeckIndex(controlledIndex, cards.length)
      : wrapDeckIndex(internalIndex, cards.length);

  const goTo = useCallback(
    (next: number) => {
      const wrapped = wrapDeckIndex(next, cards.length);
      if (controlledIndex === undefined) {
        setInternalIndex(wrapped);
      }
      onChangeIndex?.(wrapped);
    },
    [cards.length, controlledIndex, onChangeIndex]
  );

  const goPrev = useCallback(() => goTo(activeIndex - 1), [activeIndex, goTo]);
  const goNext = useCallback(() => goTo(activeIndex + 1), [activeIndex, goTo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrev]);

  if (cards.length === 0) return null;

  const single = cards.length <= 1;

  return (
    <div
      data-testid="swipe-card-deck"
      data-active-index={activeIndex}
      style={{
        position: "relative",
        width: "100%",
        padding: "6px 0 8px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 14,
      }}
    >
      {/* Quick Category Strip above Deck for direct 1-click jumping */}
      {!single && (
      <div
        role="tablist"
        aria-label="Разделы аккаунтов и скинов"
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 8,
          maxWidth: 820,
        }}
      >
        {cards.map((card, idx) => {
          const isCurrent = idx === activeIndex;
          return (
            <motion.button
              key={card.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              initial={{ opacity: 0, y: -10, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{
                duration: 0.3,
                delay: 0.04 + idx * 0.04,
                ease: [0.22, 1, 0.36, 1],
              }}
              whileHover={{ y: -1.5 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => goTo(idx)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "7px 14px",
                borderRadius: 999,
                border: isCurrent
                  ? `1px solid ${card.accentColor}`
                  : "1px solid rgba(255,255,255,0.1)",
                background: isCurrent
                  ? `linear-gradient(135deg, ${card.accentGlow}, rgba(14, 18, 28, 0.9))`
                  : "rgba(12, 16, 24, 0.56)",
                color: isCurrent ? "#F8FAFC" : "var(--text-secondary)",
                fontSize: 12,
                fontWeight: isCurrent ? 600 : 500,
                fontFamily: "var(--font-sans)",
                cursor: "pointer",
                boxShadow: isCurrent ? `0 6px 18px ${card.accentGlow}` : "none",
                transition: "all 0.22s ease",
              }}
            >
              <span style={{ color: card.accentColor, display: "inline-flex" }}>
                {card.brandIcon}
              </span>
              <span>{card.brandLabel}</span>
            </motion.button>
          );
        })}
      </div>
      )}

      {/* Main 3D Carousel Stage */}
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 980,
          minHeight: single ? 450 : 516,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          padding: single ? "4px 12px" : "4px 46px",
        }}
      >
        {/* Left Nav Arrow */}
        {!single && (
        <button
          type="button"
          onClick={goPrev}
          aria-label="Предыдущая карточка"
          className="deck-nav-btn"
          style={{ left: 6 }}
        >
          <ChevronLeft size={20} />
        </button>
        )}

        {/* Right Nav Arrow */}
        {!single && (
        <button
          type="button"
          onClick={goNext}
          aria-label="Следующая карточка"
          className="deck-nav-btn"
          style={{ right: 6 }}
        >
          <ChevronRight size={20} />
        </button>
        )}

        {/* Cards Stack with Smooth Mounted 3D Transitions */}
        <div
          style={{
            position: "relative",
            width: "100%",
            maxWidth: 452,
            height: 516,
            perspective: 1200,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {cards.map((card, idx) => {
            const offset = circularDeckOffset(idx, activeIndex, cards.length);
            const isCenter = offset === 0;
            const isAdjacent = Math.abs(offset) <= 1;

            return (
              <motion.div
                key={card.id}
                drag={isCenter ? "x" : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.18}
                onDragEnd={(_, info) => {
                  if (!isCenter) return;
                  if (info.offset.x < -75 || info.velocity.x < -380) {
                    goNext();
                  } else if (info.offset.x > 75 || info.velocity.x > 380) {
                    goPrev();
                  }
                }}
                initial={false}
                animate={{
                  x: offset * 336,
                  y: isCenter ? 0 : 8,
                  scale: isCenter ? 1 : isAdjacent ? 0.85 : 0.78,
                  opacity: isCenter ? 1 : isAdjacent ? 0.4 : 0,
                  rotateY: offset * -10,
                  zIndex: isCenter ? 10 : isAdjacent ? 4 : 1,
                }}
                transition={{
                  type: "spring",
                  stiffness: 165,
                  damping: 26,
                  mass: 1.05,
                }}
                style={{
                  position: "absolute",
                  inset: 0,
                  margin: "auto",
                  width: "100%",
                  maxWidth: 452,
                  height: 502,
                  borderRadius: 26,
                  overflow: "hidden",
                  border: isCenter
                    ? `1px solid ${card.accentColor}66`
                    : "1px solid rgba(255,255,255,0.1)",
                  background:
                    "linear-gradient(175deg, rgba(16, 20, 30, 0.96) 0%, rgba(10, 13, 20, 0.98) 100%)",
                  boxShadow: isCenter
                    ? `0 24px 56px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255,255,255,0.06) inset, 0 10px 36px ${card.accentGlow}`
                    : "0 18px 36px rgba(0, 0, 0, 0.5)",
                  pointerEvents: isAdjacent ? "auto" : "none",
                  cursor: isCenter ? "default" : isAdjacent ? "pointer" : "default",
                  display: "flex",
                  flexDirection: "column",
                  filter: isCenter ? "none" : "blur(0.5px)",
                  transition: "border-color 0.38s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.38s cubic-bezier(0.22, 1, 0.36, 1)",
                }}
                onClick={() => {
                  if (!isCenter && isAdjacent) goTo(idx);
                }}
              >
                {/* Curved Top Banner (Photo 3 Signature Chevron Header) */}
                <div
                  style={{
                    position: "relative",
                    height: 106,
                    background: card.headerGradient,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "flex-start",
                    paddingTop: 14,
                    flexShrink: 0,
                  }}
                >
                  {/* Subtle top-right slide counter */}
                  {!single && (
                  <div
                    className="font-mono"
                    style={{
                      position: "absolute",
                      top: 11,
                      right: 14,
                      fontSize: 10,
                      padding: "3px 8px",
                      borderRadius: 999,
                      background: "rgba(5, 8, 14, 0.45)",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "rgba(248, 250, 252, 0.85)",
                    }}
                  >
                    {idx + 1} / {cards.length}
                  </div>
                  )}

                  {/* Brand Emblem + Label in Curved Header */}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: "50%",
                        background: "rgba(255, 255, 255, 0.94)",
                        color: "#090D16",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
                      }}
                    >
                      {card.brandIcon}
                    </div>
                    <span
                      className="font-display"
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: "0.2em",
                        color: "rgba(255, 255, 255, 0.92)",
                        textTransform: "uppercase",
                      }}
                    >
                      {card.brandLabel}
                    </span>
                  </div>

                  {/* Angled Chevron / Wave Divider at Bottom of Header */}
                  <svg
                    viewBox="0 0 452 34"
                    preserveAspectRatio="none"
                    style={{
                      position: "absolute",
                      bottom: -1,
                      left: 0,
                      width: "100%",
                      height: 34,
                      display: "block",
                      pointerEvents: "none",
                    }}
                  >
                    <path
                      d="M0,4 Q113,30 226,30 Q339,30 452,4 L452,34 L0,34 Z"
                      fill="#0E121C"
                    />
                  </svg>

                  {/* Floating Glowing Circular Medallion Badge Overlapping Seam */}
                  <div
                    style={{
                      position: "absolute",
                      bottom: -22,
                      left: "50%",
                      transform: "translateX(-50%)",
                      width: 48,
                      height: 48,
                      borderRadius: "50%",
                      background: `radial-gradient(circle at 32% 28%, ${card.accentColor}, ${card.accentColor}CC 70%, rgba(10,14,22,0.95) 100%)`,
                      border: "3px solid #0E121C",
                      boxShadow: `0 10px 24px ${card.accentGlow}, inset 0 1px 2px rgba(255,255,255,0.55)`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#061006",
                      zIndex: 3,
                    }}
                  >
                    {card.medallionIcon}
                  </div>
                </div>

                {/* Card Body */}
                <div
                  style={{
                    flex: 1,
                    background:
                      "linear-gradient(180deg, #0E121C 0%, rgba(10, 13, 20, 0.98) 100%)",
                    padding: "28px 24px 18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 11,
                  }}
                >
                  {/* Centered Title, Subtitle & Interactive Pagination Dots (Photo 3 layout) */}
                  <div style={{ textAlign: "center" }}>
                    <h2
                      className="font-display"
                      style={{
                        margin: 0,
                        fontSize: 19,
                        fontWeight: 700,
                        color: "#F8FAFC",
                        letterSpacing: "-0.02em",
                      }}
                    >
                      {card.title}
                    </h2>
                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: 12,
                        color: "var(--text-secondary)",
                        lineHeight: 1.38,
                      }}
                    >
                      {card.subtitle}
                    </p>

                    {/* Pagination Dots Directly Underneath Subtitle */}
                    {!single && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 7,
                        marginTop: 10,
                      }}
                    >
                      {cards.map((dotCard, dotIdx) => {
                        const dotActive = dotIdx === activeIndex;
                        return (
                          <button
                            key={dotCard.id}
                            type="button"
                            aria-label={`Перейти к карточке ${dotCard.brandLabel}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              goTo(dotIdx);
                            }}
                            style={{
                              width: dotActive ? 22 : 7,
                              height: 7,
                              borderRadius: 999,
                              border: "none",
                              padding: 0,
                              cursor: "pointer",
                              background: dotActive
                                ? card.accentColor
                                : "rgba(255, 255, 255, 0.22)",
                              boxShadow: dotActive
                                ? `0 0 10px ${card.accentGlow}`
                                : "none",
                              transition: "all 0.26s cubic-bezier(0.22, 1, 0.36, 1)",
                            }}
                          />
                        );
                      })}
                    </div>
                    )}
                  </div>

                  {/* Card Main Content */}
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                      pointerEvents: isCenter ? "auto" : "none",
                    }}
                  >
                    {card.renderContent()}
                  </div>

                  {/* Bottom Footer Link (Photo 3 "Already a member? Login" equivalent) */}
                  {card.renderFooter && (
                    <div
                      style={{
                        paddingTop: 6,
                        borderTop: "1px solid rgba(255,255,255,0.06)",
                        textAlign: "center",
                        fontSize: 12.5,
                        color: "var(--text-secondary)",
                      }}
                    >
                      {card.renderFooter()}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
