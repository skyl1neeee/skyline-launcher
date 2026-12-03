import { useEffect, useState } from "react";
import {
  Cpu,
  Download,
  FolderOpen,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Power,
  Layers,
} from "lucide-react";
import { api, formatBytes, formatDownloads } from "../api";
import type {
  HorizonExtrasSettings,
  HorizonModsState,
  Instance,
  ModrinthHit,
} from "../types";
import { SpotlightCard } from "./SpotlightCard";
import { MagneticButton } from "./MagneticButton";

interface HorizonModsViewProps {
  activeInstance: Instance;
  onNotify: (msg: string) => void;
  onGoProfiles: () => void;
}

export function HorizonModsView({
  activeInstance,
  onNotify,
  onGoProfiles,
}: HorizonModsViewProps) {
  const [subTab, setSubTab] = useState<"extras" | "hmod" | "packs">("extras");
  const [state, setState] = useState<HorizonModsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Compatible Shader / ResourcePack search via Modrinth
  const [packType, setPackType] = useState<"shader" | "resourcepack">("shader");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);

  const reload = async () => {
    setLoading(true);
    try {
      const s = await api.getHorizonMods(activeInstance.id);
      setState(s);
    } catch (e) {
      onNotify(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
  }, [activeInstance.id]);

  useEffect(() => {
    if (subTab === "packs" && hits.length === 0) {
      runPackSearch();
    }
  }, [subTab, packType]);

  const updateExtras = async (patch: Partial<HorizonExtrasSettings>) => {
    if (!state) return;
    const next = { ...state.extras, ...patch };
    setState({ ...state, extras: next });
    setSaving(true);
    try {
      await api.saveHorizonExtras(activeInstance.id, next);
    } catch (e) {
      onNotify(String(e));
    } finally {
      setSaving(false);
    }
  };

  const runPackSearch = async () => {
    setSearching(true);
    try {
      const resp = await api.searchMods({
        query,
        mcVersion: "",
        loader: "Vanilla",
        projectType: packType,
        sort: "downloads",
        offset: 0,
        limit: 18,
      });
      setHits(resp.hits);
    } catch (e) {
      onNotify(String(e));
    } finally {
      setSearching(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-end",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div
            className="font-mono"
            style={{ fontSize: 10.5, letterSpacing: "0.14em", color: "var(--accent)" }}
          >
            RUST ENGINE · {activeInstance.name.toUpperCase()}
          </div>
          <h1 className="font-display" style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}>
            Моды для Minecraft на Rust (Horizon)
          </h1>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button className="studio-btn" onClick={onGoProfiles}>
            Сменить сборку
          </button>
          <button
            className="studio-btn"
            onClick={() => api.openInstanceFolder(activeInstance.id)}
          >
            <FolderOpen size={14} />
            Папка Horizon
          </button>
        </div>
      </div>

      {/* Info Banner explaining Rust vs Java */}
      <SpotlightCard
        style={{
          padding: "13px 16px",
          borderRadius: 16,
          borderColor: "rgba(var(--accent-rgb), 0.32)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Cpu size={18} color="var(--accent)" />
          <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
            Движок Horizon работает на Rust без JVM: здесь отображаются поддерживаемые{" "}
            <strong style={{ color: "#F8FAFC" }}>встроенные Rust-модули</strong>, пакеты{" "}
            <strong style={{ color: "var(--accent)" }}>.hmod</strong>, а также совместимые{" "}
            <strong style={{ color: "#7DD3FC" }}>шейдеры и ресурс-паки</strong>.
          </div>
        </div>
        {saving && (
          <span className="font-mono" style={{ fontSize: 11, color: "var(--accent)", flexShrink: 0 }}>
            Сохранение...
          </span>
        )}
      </SpotlightCard>

      {/* Sub-navigation */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[
          { id: "extras" as const, label: "Встроенные модули Horizon (10)" },
          { id: "hmod" as const, label: `Пакеты .hmod (${state?.hmods.length ?? 0})` },
          { id: "packs" as const, label: "Шейдеры и Ресурс-паки" },
        ].map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className="studio-btn"
              style={{
                padding: "8px 14px",
                fontSize: 12.5,
                borderColor: active ? "rgba(var(--accent-rgb), 0.7)" : undefined,
                background: active ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                color: active ? "var(--accent)" : undefined,
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* SubTab 1: Horizon Extras (Built-in Rust client mods) */}
      {subTab === "extras" && state && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: 12 }}>
          <ToggleFeatureCard
            title="FPS Overlay"
            badge="HUD"
            desc="Счётчик FPS и просадок 1% Low поверх экрана Horizon."
            enabled={state.extras.fps}
            onToggle={(v) => updateExtras({ fps: v })}
          >
            {state.extras.fps && (
              <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center" }}>
                <select
                  className="studio-input"
                  style={{ fontSize: 11.5, padding: "5px 8px" }}
                  value={state.extras.fps_corner}
                  onChange={(e) => updateExtras({ fps_corner: e.target.value })}
                >
                  <option value="top_left" style={{ background: "#0B0E17" }}>Левый верх</option>
                  <option value="top_right" style={{ background: "#0B0E17" }}>Правый верх</option>
                  <option value="bottom_left" style={{ background: "#0B0E17" }}>Левый низ</option>
                  <option value="bottom_right" style={{ background: "#0B0E17" }}>Правый низ</option>
                </select>
                <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
                  <input
                    type="checkbox"
                    checked={state.extras.fps_lows}
                    onChange={(e) => updateExtras({ fps_lows: e.target.checked })}
                  />
                  1% Low
                </label>
              </div>
            )}
          </ToggleFeatureCard>

          <ToggleFeatureCard
            title="Horizon Minimap"
            badge="HUD"
            desc="Нативная мини-карта мира на Rust с выбором формы и зума."
            enabled={state.extras.minimap}
            onToggle={(v) => updateExtras({ minimap: v })}
          >
            {state.extras.minimap && (
              <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                <select
                  className="studio-input"
                  style={{ fontSize: 11.5, padding: "5px 8px", width: 110 }}
                  value={state.extras.minimap_shape}
                  onChange={(e) => updateExtras({ minimap_shape: e.target.value })}
                >
                  <option value="square" style={{ background: "#0B0E17" }}>Квадрат</option>
                  <option value="round" style={{ background: "#0B0E17" }}>Круг</option>
                </select>
                <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
                  <input
                    type="checkbox"
                    checked={state.extras.minimap_rotate}
                    onChange={(e) => updateExtras({ minimap_rotate: e.target.checked })}
                  />
                  Вращать
                </label>
              </div>
            )}
          </ToggleFeatureCard>

          <ToggleFeatureCard
            title="Zoom (Оптический зум)"
            badge="CAMERA"
            desc="Плавное приближение камеры по клавише как в OptiFine."
            enabled={state.extras.zoom}
            onToggle={(v) => updateExtras({ zoom: v })}
          >
            {state.extras.zoom && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                <span className="font-mono" style={{ fontSize: 11.5, color: "var(--accent)" }}>
                  {state.extras.zoom_level}x
                </span>
                <input
                  type="range"
                  min={2}
                  max={12}
                  step={1}
                  value={state.extras.zoom_level}
                  onChange={(e) => updateExtras({ zoom_level: Number(e.target.value) })}
                  className="studio-range"
                />
              </div>
            )}
          </ToggleFeatureCard>

          <ToggleFeatureCard
            title="Keystrokes & CPS"
            badge="HUD"
            desc="Отображение нажатий WASD и счётчика кликов в секунду."
            enabled={state.extras.keystrokes}
            onToggle={(v) => updateExtras({ keystrokes: v })}
          >
            {state.extras.keystrokes && (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, marginTop: 10 }}>
                <input
                  type="checkbox"
                  checked={state.extras.keystrokes_cps}
                  onChange={(e) => updateExtras({ keystrokes_cps: e.target.checked })}
                />
                Показывать CPS (клики/сек)
              </label>
            )}
          </ToggleFeatureCard>

          <ToggleFeatureCard
            title="Dynamic Lights"
            badge="RENDER"
            desc="Динамическое освещение от факелов и светящихся предметов в руках."
            enabled={state.extras.dynamic_lights}
            onToggle={(v) => updateExtras({ dynamic_lights: v })}
          />

          <ToggleFeatureCard
            title="Fullbright"
            badge="RENDER"
            desc="Максимальная видимость в пещерах и тёмных биомах без факелов."
            enabled={state.extras.fullbright}
            onToggle={(v) => updateExtras({ fullbright: v })}
          />

          <ToggleFeatureCard
            title="Mouse Tweaks"
            badge="QOL"
            desc="Удобное перетаскивание стаков и прокрутка колесом в сундуках."
            enabled={state.extras.mouse_tweaks}
            onToggle={(v) => updateExtras({ mouse_tweaks: v })}
          />

          <ToggleFeatureCard
            title="Inventory Sort"
            badge="QOL"
            desc="Мгновенная сортировка инвентаря и сундуков в один клик."
            enabled={state.extras.sort}
            onToggle={(v) => updateExtras({ sort: v })}
          />

          <ToggleFeatureCard
            title="Auto Reconnect"
            badge="NETWORK"
            desc="Автоматическое переподключение к серверу при обрыве связи."
            enabled={state.extras.auto_reconnect}
            onToggle={(v) => updateExtras({ auto_reconnect: v })}
          />

          <ToggleFeatureCard
            title="Discord Rich Presence"
            badge="SOCIAL"
            desc="Отображение активности Minecraft Rust в профиле Discord."
            enabled={state.extras.discord_presence}
            onToggle={(v) => updateExtras({ discord_presence: v })}
          />
        </div>
      )}

      {/* SubTab 2: .hmod files & Registry */}
      {subTab === "hmod" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              {state?.registry_note || "Загрузка .hmod..."}
            </div>
            <MagneticButton
              className="studio-btn studio-btn-jade"
              onClick={async () => {
                const updated = await api.pickAndImportHorizonMods(activeInstance.id);
                setState(updated);
                onNotify("Пакеты .hmod обновлены.");
              }}
            >
              <Plus size={14} />
              Импортировать .hmod
            </MagneticButton>
          </div>

          {loading ? (
            <div style={{ padding: 24, color: "var(--text-secondary)" }}>Сканирование horizon-mods...</div>
          ) : (state?.hmods.length ?? 0) === 0 ? (
            <SpotlightCard style={{ padding: 26, borderRadius: 18, textAlign: "center" }}>
              <Sparkles size={26} color="var(--accent)" />
              <div style={{ fontWeight: 700, marginTop: 8 }}>Пока нет установленных .hmod файлов</div>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
                Вы можете загрузить файлы <code>.hmod</code> с компьютера или включить встроенные Rust-модули.
              </div>
            </SpotlightCard>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {state?.hmods.map((m) => (
                <SpotlightCard
                  key={m.file_name}
                  style={{
                    padding: "12px 16px",
                    borderRadius: 14,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: 14 }}>{m.name}</span>
                      <span
                        className="font-mono"
                        style={{
                          fontSize: 10,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background: "rgba(var(--accent-rgb), 0.16)",
                          color: "var(--accent)",
                        }}
                      >
                        {m.kind} · {m.version}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                      {m.description} · {formatBytes(m.size_bytes)}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className={m.enabled ? "studio-btn studio-btn-jade" : "studio-btn"}
                      style={{ padding: "7px 12px", fontSize: 12 }}
                      onClick={async () => {
                        const updated = await api.toggleHorizonMod(
                          activeInstance.id,
                          m.id,
                          !m.enabled
                        );
                        setState(updated);
                      }}
                    >
                      <Power size={13} />
                      {m.enabled ? "Включён" : "Выключен"}
                    </button>
                    <button
                      className="studio-btn studio-btn-danger"
                      style={{ padding: "7px 10px" }}
                      onClick={async () => {
                        const updated = await api.removeHorizonMod(
                          activeInstance.id,
                          m.file_name,
                          m.id
                        );
                        setState(updated);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </SpotlightCard>
              ))}
            </div>
          )}

          {state?.remote_mods && state.remote_mods.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 10 }}>
              {state.remote_mods.map((rm) => (
                <SpotlightCard key={rm.id} style={{ padding: 14, borderRadius: 14 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{rm.name}</div>
                  <div className="font-mono" style={{ fontSize: 11, color: "var(--accent)", marginTop: 2 }}>
                    {rm.kind} · {rm.version} · {rm.author}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 6 }}>
                    {rm.description}
                  </div>
                  <MagneticButton
                    className="studio-btn studio-btn-jade"
                    style={{ marginTop: 10, width: "100%", padding: "7px 12px", fontSize: 12 }}
                    onClick={async () => {
                      const updated = await api.installHorizonRemoteMod(
                        activeInstance.id,
                        rm.id,
                        rm.download_url
                      );
                      setState(updated);
                      onNotify(`Установлен мод ${rm.name}`);
                    }}
                  >
                    <Download size={13} />
                    Установить .hmod
                  </MagneticButton>
                </SpotlightCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: Shaders & Resource Packs for Horizon */}
      {subTab === "packs" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className="studio-btn"
              style={{
                borderColor: packType === "shader" ? "rgba(var(--accent-rgb), 0.7)" : undefined,
                background: packType === "shader" ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                color: packType === "shader" ? "var(--accent)" : undefined,
              }}
              onClick={() => {
                setPackType("shader");
                setHits([]);
              }}
            >
              <Layers size={14} /> Шейдеры (shaderpacks)
            </button>
            <button
              className="studio-btn"
              style={{
                borderColor: packType === "resourcepack" ? "rgba(var(--accent-rgb), 0.7)" : undefined,
                background: packType === "resourcepack" ? "rgba(var(--accent-rgb), 0.16)" : undefined,
                color: packType === "resourcepack" ? "var(--accent)" : undefined,
              }}
              onClick={() => {
                setPackType("resourcepack");
                setHits([]);
              }}
            >
              <Sparkles size={14} /> Ресурс-паки (resourcepacks)
            </button>
            <input
              className="studio-input"
              style={{ flex: 1, minWidth: 200 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runPackSearch()}
              placeholder="Поиск шейдеров / ресурс-паков на Modrinth..."
            />
            <MagneticButton className="studio-btn studio-btn-jade" onClick={runPackSearch}>
              <Search size={14} />
              Найти
            </MagneticButton>
          </div>

          {searching ? (
            <div style={{ padding: 24, color: "var(--text-secondary)" }}>Поиск на Modrinth...</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: 12 }}>
              {hits.map((h) => (
                <SpotlightCard
                  key={h.project_id}
                  style={{
                    padding: 15,
                    borderRadius: 16,
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    {h.icon_url && (
                      <img
                        src={h.icon_url}
                        alt=""
                        style={{ width: 42, height: 42, borderRadius: 10, objectFit: "cover" }}
                      />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{h.title}</div>
                      <div className="font-mono" style={{ fontSize: 10.5, color: "var(--text-secondary)" }}>
                        {h.author} · {formatDownloads(h.downloads)} скач.
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "var(--text-secondary)",
                          marginTop: 4,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {h.description}
                      </div>
                    </div>
                  </div>

                  <MagneticButton
                    className="studio-btn studio-btn-jade"
                    style={{ width: "100%", padding: "7px 12px", fontSize: 12 }}
                    disabled={installingId !== null}
                    onClick={async () => {
                      setInstallingId(h.project_id);
                      try {
                        await api.installMod({
                          instanceId: activeInstance.id,
                          projectId: h.project_id,
                          explicitVersionId: null,
                          projectType: packType,
                        });
                        onNotify(`Установлено для Horizon: ${h.title}`);
                      } catch (e) {
                        onNotify(String(e));
                      } finally {
                        setInstallingId(null);
                      }
                    }}
                  >
                    <Download size={13} />
                    {installingId === h.project_id ? "Скачивание..." : "Установить в Horizon"}
                  </MagneticButton>
                </SpotlightCard>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ToggleFeatureCard({
  title,
  badge,
  desc,
  enabled,
  onToggle,
  children,
}: {
  title: string;
  badge: string;
  desc: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <SpotlightCard
      style={{
        padding: 16,
        borderRadius: 16,
        borderColor: enabled ? "rgba(var(--accent-rgb), 0.48)" : "rgba(255,255,255,0.08)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 14, color: "#F8FAFC" }}>{title}</span>
            <span
              className="font-mono"
              style={{
                fontSize: 9.5,
                padding: "2px 6px",
                borderRadius: 999,
                background: enabled ? "rgba(var(--accent-rgb), 0.18)" : "rgba(255,255,255,0.06)",
                color: enabled ? "var(--accent)" : "var(--text-secondary)",
              }}
            >
              {badge}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>{desc}</div>
        </div>

        <button
          className={enabled ? "studio-btn studio-btn-jade" : "studio-btn"}
          style={{ padding: "6px 11px", fontSize: 11.5, flexShrink: 0 }}
          onClick={() => onToggle(!enabled)}
        >
          {enabled ? "ВКЛ" : "ВЫКЛ"}
        </button>
      </div>
      {children}
    </SpotlightCard>
  );
}
