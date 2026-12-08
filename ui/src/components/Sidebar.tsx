import { motion } from "framer-motion";
import {
  Compass,
  Layers,
  Package,
  Shirt,
  Users,
  UserCheck,
  Palette,
  Terminal,
  SlidersHorizontal,
  ChevronRight,
} from "lucide-react";
import type { Account, NavTab } from "../types";
import { PixelAvatar } from "./PixelAvatar";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeAccount: Account | null;
  avatarDataUrls?: Record<string, string>;
  skinDataUrls?: Record<string, string>;
  modsCount: number;
  friendsOnlineCount?: number;
  isLaunching: boolean;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: "home", label: "Главная", icon: Compass },
  { id: "profiles", label: "Сборки", icon: Layers },
  { id: "mods", label: "Моды", icon: Package },
  { id: "skins", label: "Скины", icon: Shirt },
  { id: "friends", label: "Друзья", icon: Users },
  { id: "accounts", label: "Аккаунты", icon: UserCheck },
  { id: "customize", label: "Кастомизация", icon: Palette },
  { id: "logs", label: "Консоль", icon: Terminal },
  { id: "settings", label: "Настройки", icon: SlidersHorizontal },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  activeAccount,
  avatarDataUrls = {},
  skinDataUrls = {},
  modsCount,
  friendsOnlineCount = 0,
  isLaunching,
}: SidebarProps) {
  return (
    <aside
      style={{
        width: 226,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "14px 11px",
        borderRight: "1px solid rgba(255,255,255,0.1)",
        background:
          "linear-gradient(180deg, rgba(20, 24, 34, 0.56) 0%, rgba(10, 13, 20, 0.68) 100%)",
        backdropFilter: "blur(var(--glass-blur))",
        boxShadow: "inset -1px 0 0 rgba(255,255,255,0.05)",
        position: "relative",
        zIndex: 20,
      }}
    >
      <div>
        <div
          className="font-mono"
          style={{
            fontSize: 10,
            letterSpacing: "0.14em",
            color: "var(--text-muted)",
            padding: "2px 12px 8px",
          }}
        >
          НАВИГАЦИЯ
        </div>

        <nav style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                data-cursor="pointer"
                className={active ? undefined : "sidebar-nav-btn"}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 11,
                  border: "none",
                  background: "transparent",
                  color: active ? "#F8FAFC" : "var(--text-secondary)",
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                  fontFamily: "var(--font-sans)",
                  textAlign: "left",
                  transition: "color 0.2s ease, background 0.2s ease",
                }}
              >
                {active && (
                  <motion.div
                    layoutId="nav-active-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: 11,
                      background:
                        "linear-gradient(135deg, rgba(255,255,255,0.14) 0%, rgba(var(--accent-rgb), 0.16) 55%, rgba(0,0,0,0.22) 100%)",
                      border: "1px solid rgba(var(--accent-rgb), 0.45)",
                      boxShadow:
                        "inset 0 1px 0 rgba(255,255,255,0.28), 0 6px 18px rgba(var(--accent-rgb), 0.16)",
                      zIndex: 0,
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        left: 4,
                        top: 7,
                        bottom: 7,
                        width: 3,
                        borderRadius: 999,
                        background: "var(--accent)",
                        boxShadow: "0 0 10px var(--accent)",
                      }}
                    />
                  </motion.div>
                )}
                <span
                  style={{
                    position: "relative",
                    zIndex: 1,
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <span style={{ color: active ? "var(--accent)" : "inherit", display: "flex" }}>
                    <Icon size={16} />
                  </span>
                  {item.label}
                </span>

                {item.id === "mods" && modsCount > 0 && (
                  <span
                    className="font-mono"
                    style={{
                      position: "relative",
                      zIndex: 1,
                      fontSize: 10.5,
                      padding: "2px 7px",
                      borderRadius: 999,
                      background: active
                        ? "rgba(var(--accent-rgb), 0.22)"
                        : "rgba(255,255,255,0.07)",
                      color: active ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    {modsCount}
                  </span>
                )}

                {item.id === "friends" && friendsOnlineCount > 0 && (
                  <span
                    className="font-mono"
                    style={{
                      position: "relative",
                      zIndex: 1,
                      fontSize: 10.5,
                      padding: "2px 7px",
                      borderRadius: 999,
                      background: "rgba(var(--accent-rgb), 0.18)",
                      color: "var(--accent)",
                    }}
                  >
                    {friendsOnlineCount}
                  </span>
                )}

                {item.id === "logs" && isLaunching && (
                  <span
                    style={{
                      position: "relative",
                      zIndex: 1,
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      background: "var(--accent)",
                      boxShadow: "0 0 10px var(--accent)",
                    }}
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Active Account Pill */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <button
          onClick={() => onSelectTab("accounts")}
          data-cursor="pointer"
          className="spotlight-card"
          style={{
            width: "100%",
            padding: 10,
            borderRadius: 14,
            display: "flex",
            alignItems: "center",
            gap: 10,
            textAlign: "left",
          }}
        >
          {activeAccount ? (
            <>
              <PixelAvatar
                username={activeAccount.username}
                kind={activeAccount.kind}
                size={36}
                avatarSrc={
                  avatarDataUrls[activeAccount.id] ||
                  activeAccount.avatar_url ||
                  null
                }
                skinSrc={skinDataUrls[activeAccount.id] || null}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "#F8FAFC",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {activeAccount.username}
                </div>
                <div
                  className="font-mono"
                  style={{
                    fontSize: 10.5,
                    color:
                      activeAccount.kind === "Microsoft"
                        ? "#22C55E"
                        : activeAccount.kind === "SkylineCloud"
                        ? "var(--accent)"
                        : activeAccount.kind === "ElyBy"
                        ? "#38BDF8"
                        : "#F59E0B",
                  }}
                >
                  {activeAccount.kind === "Microsoft"
                    ? "MOJANG / MS"
                    : activeAccount.kind === "SkylineCloud"
                    ? "SKYLINE CLOUD"
                    : activeAccount.kind === "ElyBy"
                    ? "ELY.BY"
                    : "OFFLINE"}
                </div>
              </div>
              <ChevronRight size={15} color="#64748B" />
            </>
          ) : (
            <div style={{ padding: "4px 2px" }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: "#FDA4AF" }}>
                Нет аккаунта
              </div>
              <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                Создать или войти →
              </div>
            </div>
          )}
        </button>
      </div>
    </aside>
  );
}
