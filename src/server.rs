use crate::config::sanitize_slug;
use crate::coop::{probe_tcp_port_open, CoopHostStatus, CoopManager};
use crate::horizon::{
    download_and_prepare_horizon, prepare_horizon_resources_if_needed,
    read_mc_version_from_horizon_root, resolve_horizon_root,
};
use crate::minecraft::{ensure_vanilla_server_jar_and_java, fetch_loader_versions};
use crate::models::{GameEngine, ModLoader};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const CLIENT_ONLY_MOD_PREFIXES: &[&str] = &[
    "sodium-",
    "iris-",
    "modmenu-",
    "reeses-sodium-options",
    "sodium-extra",
    "lambdynamiclights",
    "entityculling",
    "immediatelyfast",
    "dynamic-fps",
    "continuity",
    "zoomify",
    "emotecraft",
    "essential",
    "essential-",
    "notenoughanimations",
    "3dskinlayers",
    "skinlayers3d",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomServerCommand {
    pub trigger: String,
    pub action: String,
    pub enabled: bool,
}

pub fn default_custom_commands() -> Vec<CustomServerCommand> {
    vec![
        CustomServerCommand {
            trigger: "//wand".to_string(),
            action: "give {player} wooden_axe 1; tellraw {player} {\"text\":\"[Skyline] Выдан //wand!\",\"color\":\"green\"}".to_string(),
            enabled: true,
        },
        CustomServerCommand {
            trigger: "/vanish".to_string(),
            action: "__TOGGLE_VANISH__".to_string(),
            enabled: true,
        },
        CustomServerCommand {
            trigger: "/heal".to_string(),
            action: "effect give {player} minecraft:instant_health 1 10 true; effect give {player} minecraft:saturation 1 10 true".to_string(),
            enabled: true,
        },
        CustomServerCommand {
            trigger: "/day".to_string(),
            action: "time set day".to_string(),
            enabled: true,
        },
        CustomServerCommand {
            trigger: "/gmc".to_string(),
            action: "gamemode creative {player}".to_string(),
            enabled: true,
        },
        CustomServerCommand {
            trigger: "/gms".to_string(),
            action: "gamemode survival {player}".to_string(),
            enabled: true,
        },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartServerRequest {
    pub engine: GameEngine,
    pub mc_version: String,
    pub loader: ModLoader,
    pub loader_version: Option<String>,
    pub horizon_channel: Option<String>,
    pub room_name: String,
    pub world_name: String,
    pub port: u16,
    pub memory_mb: u32,
    pub online_mode: bool,
    pub try_upnp: bool,
    pub mods_source_dir: Option<PathBuf>,
    pub copy_mods: bool,
    #[serde(default)]
    pub gamemode: Option<String>,
    #[serde(default)]
    pub difficulty: Option<String>,
    #[serde(default)]
    pub pvp: Option<bool>,
    #[serde(default)]
    pub max_players: Option<u32>,
    #[serde(default)]
    pub view_distance: Option<u32>,
    #[serde(default)]
    pub custom_commands: Option<Vec<CustomServerCommand>>,
    pub source_instance: Option<(crate::models::Instance, PathBuf)>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LocalServerStatus {
    pub active: bool,
    pub starting: bool,
    pub engine: String,
    pub mc_version: String,
    pub loader: String,
    pub port: u16,
    pub room_name: String,
    pub world_name: String,
    pub online_mode: bool,
    pub local_connect_addr: Option<String>,
    pub server_dir: Option<String>,
    pub logs: Vec<String>,
    pub error: Option<String>,
}

pub struct ServerManager {
    status: Arc<Mutex<LocalServerStatus>>,
    pid: Arc<Mutex<Option<u32>>>,
    stdin: Arc<Mutex<Option<std::process::ChildStdin>>>,
    generation: Arc<AtomicU64>,
    custom_commands: Arc<Mutex<Vec<CustomServerCommand>>>,
    vanished_players: Arc<Mutex<HashSet<String>>>,
}

impl Default for ServerManager {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for ServerManager {
    fn drop(&mut self) {
        self.stop_server();
    }
}

impl ServerManager {
    pub fn new() -> Self {
        Self {
            status: Arc::new(Mutex::new(LocalServerStatus::default())),
            pid: Arc::new(Mutex::new(None)),
            stdin: Arc::new(Mutex::new(None)),
            generation: Arc::new(AtomicU64::new(0)),
            custom_commands: Arc::new(Mutex::new(default_custom_commands())),
            vanished_players: Arc::new(Mutex::new(HashSet::new())),
        }
    }

    pub fn set_custom_commands(&self, cmds: Vec<CustomServerCommand>) {
        if let Ok(mut g) = self.custom_commands.lock() {
            *g = cmds;
        }
    }

    pub fn get_custom_commands(&self) -> Vec<CustomServerCommand> {
        self.custom_commands
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| default_custom_commands())
    }

    pub fn snapshot(&self) -> LocalServerStatus {
        self.status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn append_log(&self, line: String) {
        if let Ok(mut g) = self.status.lock() {
            g.logs.push(line);
            if g.logs.len() > 140 {
                let drop_n = g.logs.len() - 140;
                g.logs.drain(0..drop_n);
            }
        }
    }

    pub fn send_command(&self, command: &str) -> Result<(), String> {
        let trimmed = command.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let mut guard = self
            .stdin
            .lock()
            .map_err(|_| "Ошибка блокировки консоли сервера".to_string())?;
        let Some(ref mut writer) = *guard else {
            return Err("Встроенный сервер сейчас не запущен.".to_string());
        };
        writeln!(writer, "{trimmed}").map_err(|e| format!("Не удалось отправить команду: {e}"))?;
        let _ = writer.flush();
        self.append_log(format!("> {trimmed}"));
        Ok(())
    }

    pub fn stop_server(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);

        if let Ok(mut guard) = self.stdin.lock() {
            if let Some(mut writer) = guard.take() {
                let _ = writeln!(writer, "stop");
                let _ = writer.flush();
            }
        }

        if let Ok(mut pid_guard) = self.pid.lock() {
            if let Some(pid) = pid_guard.take() {
                #[cfg(target_os = "windows")]
                {
                    let _ = std::process::Command::new("taskkill")
                        .args(["/PID", &pid.to_string(), "/T", "/F"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .status();
                }
                #[cfg(not(target_os = "windows"))]
                {
                    let _ = std::process::Command::new("kill")
                        .args(["-TERM", &pid.to_string()])
                        .status();
                }
            }
        }

        if let Ok(mut st) = self.status.lock() {
            st.active = false;
            st.starting = false;
            st.local_connect_addr = None;
        }
    }

    pub async fn start_and_host(
        &self,
        client: &Client,
        data_dir: &Path,
        coop: &CoopManager,
        req: StartServerRequest,
        host_nick: String,
    ) -> Result<(LocalServerStatus, CoopHostStatus), String> {
        self.stop_server();
        coop.stop_host();

        if let Some(ref cmds) = req.custom_commands {
            self.set_custom_commands(cmds.clone());
        }
        if let Ok(mut vp) = self.vanished_players.lock() {
            vp.clear();
        }

        let my_gen = self.generation.fetch_add(1, Ordering::SeqCst) + 1;

        let requested_port = if req.port == 0 { 25565 } else { req.port };
        let actual_port = pick_available_port(requested_port);

        let room_name = if req.room_name.trim().is_empty() {
            format!("Сервер {}", host_nick)
        } else {
            req.room_name.trim().to_string()
        };
        let world_name = if req.world_name.trim().is_empty() {
            "SkylineWorld".to_string()
        } else {
            req.world_name.trim().to_string()
        };

        let mut resolved_mc_ver = req.mc_version.clone();
        let engine_label = match req.engine {
            GameEngine::RustHorizon => "RustHorizon".to_string(),
            GameEngine::Java => "Java".to_string(),
        };
        let loader_label = match req.engine {
            GameEngine::RustHorizon => "Horizon".to_string(),
            GameEngine::Java => req.loader.short_name().to_string(),
        };

        {
            if let Ok(mut st) = self.status.lock() {
                *st = LocalServerStatus {
                    active: false,
                    starting: true,
                    engine: engine_label.clone(),
                    mc_version: resolved_mc_ver.clone(),
                    loader: loader_label.clone(),
                    port: actual_port,
                    room_name: room_name.clone(),
                    world_name: world_name.clone(),
                    online_mode: req.online_mode,
                    local_connect_addr: None,
                    server_dir: None,
                    logs: vec![format!(
                        "[Skyline] Подготовка сервера {} {} ({}) на порту {actual_port}...",
                        engine_label, resolved_mc_ver, loader_label
                    )],
                    error: None,
                };
            }
        }

        let (mut cmd, srv_dir) = match req.engine {
            GameEngine::RustHorizon => {
                let channel = req.horizon_channel.as_deref().unwrap_or("nightly");
                let horizon_root = match resolve_horizon_root(data_dir, Some(channel)) {
                    Some(r) => r,
                    None => {
                        let dl_ch = if channel == "local" { "nightly" } else { channel };
                        let url = crate::horizon::horizon_download_urls(dl_ch, None)
                            .into_iter()
                            .next()
                            .unwrap_or_else(|| {
                                format!(
                                    "https://github.com/horizon-rust/horizon/releases/download/{dl_ch}/horizon-windows-x64.zip"
                                )
                            });
                        self.append_log(format!("[Skyline] Скачивание сборки Horizon ({dl_ch})..."));
                        download_and_prepare_horizon(client, data_dir, dl_ch, &url, None).await?
                    }
                };
                resolved_mc_ver = read_mc_version_from_horizon_root(&horizon_root);
                if let Ok(mut st) = self.status.lock() {
                    st.mc_version = resolved_mc_ver.clone();
                }

                let server_exe = horizon_root.join("horizon-server.exe");
                if !server_exe.is_file() {
                    return Err(format!(
                        "Не найден horizon-server.exe в папке {}",
                        horizon_root.display()
                    ));
                }

                self.append_log("[Skyline] Проверка ресурсов Horizon для сервера...".to_string());
                prepare_horizon_resources_if_needed(
                    client,
                    data_dir,
                    &horizon_root,
                    &resolved_mc_ver,
                    None,
                )
                .await?;
                let res_dir = horizon_root
                    .join(".local")
                    .join("horizon-client")
                    .join(&resolved_mc_ver);

                let srv_dir = data_dir
                    .join("servers")
                    .join(format!("horizon-{}", sanitize_slug(&world_name)));
                std::fs::create_dir_all(&srv_dir)
                    .map_err(|e| format!("Не удалось создать папку сервера: {e}"))?;

                let toml_path = srv_dir.join("server.toml");
                if !toml_path.is_file() {
                    let init_exe = server_exe.clone();
                    let init_dir = srv_dir.clone();
                    let w_arg = world_name.clone();
                    let p_arg = actual_port.to_string();
                    let init_out = tokio::task::spawn_blocking(move || {
                        let mut c = std::process::Command::new(&init_exe);
                        c.arg("--dir")
                            .arg(&init_dir)
                            .arg("init")
                            .arg("--eula")
                            .arg("--world")
                            .arg(&w_arg)
                            .arg("--port")
                            .arg(&p_arg)
                            .arg("--no-whitelist")
                            .arg("--offline")
                            .arg("--yes");
                        #[cfg(target_os = "windows")]
                        c.creation_flags(CREATE_NO_WINDOW);
                        c.output()
                    })
                    .await
                    .map_err(|e| e.to_string())?
                    .map_err(|e| format!("Ошибка horizon-server init: {e}"))?;

                    if !init_out.status.success() {
                        let err_msg = String::from_utf8_lossy(&init_out.stderr);
                        return Err(format!("horizon-server init завершился с ошибкой: {err_msg}"));
                    }
                }

                write_eula_txt(&srv_dir)?;
                upsert_horizon_server_toml(
                    &toml_path,
                    actual_port,
                    req.online_mode,
                    &room_name,
                    &world_name,
                    &res_dir,
                )?;

                let mut cmd = std::process::Command::new(&server_exe);
                cmd.current_dir(&srv_dir)
                    .arg("--dir")
                    .arg(&srv_dir)
                    .arg("run");
                (cmd, srv_dir)
            }
            GameEngine::Java => {
                self.append_log(format!(
                    "[Skyline] Подготовка Java-сервера Minecraft {}...",
                    req.mc_version
                ));
                let (vanilla_server_jar, java_exe, required_java) =
                    ensure_vanilla_server_jar_and_java(client, data_dir, &req.mc_version, None)
                        .await?;
                self.append_log(format!(
                    "[Skyline] Java {required_java}+ готова: {}",
                    java_exe.display()
                ));

                let srv_dir = data_dir.join("servers").join(format!(
                    "java-{}-{}-{}",
                    sanitize_slug(&req.mc_version),
                    sanitize_slug(req.loader.short_name()),
                    sanitize_slug(&world_name)
                ));
                std::fs::create_dir_all(&srv_dir)
                    .map_err(|e| format!("Не удалось создать папку сервера: {e}"))?;

                let launch_jar = if req.loader == ModLoader::Fabric {
                    self.append_log("[Skyline] Подготовка Fabric Server launcher...".to_string());
                    ensure_fabric_server_jar(
                        client,
                        &srv_dir,
                        &req.mc_version,
                        req.loader_version.as_deref(),
                    )
                    .await?
                } else {
                    vanilla_server_jar
                };

                if req.copy_mods {
                    if let Some(ref src_mods) = req.mods_source_dir {
                        let dst_mods = srv_dir.join("mods");
                        let (copied, skipped) = sync_server_mods(src_mods, &dst_mods);
                        if copied > 0 || !skipped.is_empty() {
                            self.append_log(format!(
                                "[Skyline] Скопировано модов: {copied}{}",
                                if skipped.is_empty() {
                                    String::new()
                                } else {
                                    format!(" (пропущены клиентские: {})", skipped.join(", "))
                                }
                            ));
                        }
                    }
                }

                write_eula_txt(&srv_dir)?;
                let port_str = actual_port.to_string();
                let online_str = if req.online_mode { "true" } else { "false" };
                let gm_str = req.gamemode.as_deref().unwrap_or("survival");
                let diff_str = req.difficulty.as_deref().unwrap_or("normal");
                let pvp_str = if req.pvp.unwrap_or(true) { "true" } else { "false" };
                let max_p_str = req.max_players.unwrap_or(20).clamp(1, 100).to_string();
                let vd = req.view_distance.unwrap_or(10).clamp(4, 32);
                let vd_str = vd.to_string();
                let sim_dist_str = vd.min(8).to_string();
                upsert_server_properties(
                    &srv_dir.join("server.properties"),
                    &[
                        ("server-port", &port_str),
                        ("server-ip", ""),
                        ("online-mode", online_str),
                        ("enforce-secure-profile", "false"),
                        ("white-list", "false"),
                        ("enforce-whitelist", "false"),
                        ("level-name", &world_name),
                        ("motd", &room_name),
                        ("gamemode", gm_str),
                        ("difficulty", diff_str),
                        ("pvp", pvp_str),
                        ("max-players", &max_p_str),
                        ("view-distance", &vd_str),
                        ("simulation-distance", &sim_dist_str),
                        ("network-compression-threshold", "512"),
                        ("sync-chunk-writes", "false"),
                        ("use-native-transport", "true"),
                    ],
                )?;

                let mem = req.memory_mb.clamp(1024, 16384);
                let mut cmd = std::process::Command::new(&java_exe);
                cmd.current_dir(&srv_dir)
                    .arg(format!("-Xmx{mem}M"))
                    .arg("-Xms512M")
                    .arg("-XX:+UseG1GC")
                    .arg("-XX:MaxGCPauseMillis=25")
                    .arg("-XX:+UnlockExperimentalVMOptions")
                    .arg("-XX:G1NewSizePercent=30")
                    .arg("-Djava.net.preferIPv4Stack=true")
                    .arg("-jar")
                    .arg(&launch_jar)
                    .arg("nogui");
                (cmd, srv_dir)
            }
        };

        if let Ok(mut st) = self.status.lock() {
            st.server_dir = Some(srv_dir.display().to_string());
        }

        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Не удалось запустить сервер: {e}"))?;
        let child_pid = child.id();

        if let Ok(mut p) = self.pid.lock() {
            *p = Some(child_pid);
        }
        if let Ok(mut si) = self.stdin.lock() {
            *si = child.stdin.take();
        }

        let status_arc = self.status.clone();
        let pid_arc = self.pid.clone();
        let stdin_arc = self.stdin.clone();
        let gen_arc = self.generation.clone();
        let cmds_arc = self.custom_commands.clone();
        let vanish_arc = self.vanished_players.clone();

        if let Some(stdout) = child.stdout.take() {
            let st_c = status_arc.clone();
            let si_c = stdin_arc.clone();
            let cm_c = cmds_arc.clone();
            let vn_c = vanish_arc.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    try_dispatch_custom_chat_command(&line, &cm_c, &vn_c, &si_c, &st_c);
                    push_log_to_status(&st_c, line);
                }
            });
        }
        if let Some(stderr) = child.stderr.take() {
            let st_c = status_arc.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    push_log_to_status(&st_c, format!("[STDERR] {line}"));
                }
            });
        }

        let exited_early = Arc::new(Mutex::new(None::<Option<i32>>));
        let exit_flag = exited_early.clone();
        std::thread::spawn(move || {
            let status_res = child.wait();
            if gen_arc.load(Ordering::SeqCst) == my_gen {
                let code = status_res.ok().and_then(|s| s.code());
                if let Ok(mut ef) = exit_flag.lock() {
                    *ef = Some(code);
                }
                if let Ok(mut p) = pid_arc.lock() {
                    if *p == Some(child_pid) {
                        *p = None;
                    }
                }
                if let Ok(mut si) = stdin_arc.lock() {
                    *si = None;
                }
                if let Ok(mut st) = status_arc.lock() {
                    st.active = false;
                    st.starting = false;
                    st.local_connect_addr = None;
                    st.logs.push(format!("[Skyline] Сервер остановлен (код {code:?})."));
                }
            }
        });

        // Wait until server world initialization finishes AND TCP port accepts connections
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(90);
        let mut ready = false;
        let mut tcp_seen_at: Option<std::time::Instant> = None;

        while std::time::Instant::now() < deadline {
            if let Ok(ef) = exited_early.lock() {
                if let Some(code) = *ef {
                    let tail = self
                        .snapshot()
                        .logs
                        .into_iter()
                        .rev()
                        .take(8)
                        .collect::<Vec<_>>()
                        .into_iter()
                        .rev()
                        .collect::<Vec<_>>()
                        .join(" | ");
                    self.stop_server();
                    return Err(format!(
                        "Сервер завершился при запуске (код {code:?}): {tail}"
                    ));
                }
            }

            let done_logged = self
                .status
                .lock()
                .map(|g| {
                    g.logs
                        .iter()
                        .any(|l| l.contains("Done (") || l.contains("Done!"))
                })
                .unwrap_or(false);

            let port_open = probe_tcp_port_open(actual_port).await;
            if port_open {
                let first = *tcp_seen_at.get_or_insert_with(std::time::Instant::now);
                if done_logged || first.elapsed() >= std::time::Duration::from_secs(6) {
                    ready = true;
                    break;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        }

        if !ready {
            let tail = self
                .snapshot()
                .logs
                .into_iter()
                .rev()
                .take(8)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join(" | ");
            self.stop_server();
            return Err(format!(
                "Таймаут запуска сервера на порту {actual_port}. Логи: {tail}"
            ));
        }

        self.append_log(format!(
            "[Skyline] Сервер готов! Поднятие Iroh P2P-туннеля на 127.0.0.1:{actual_port}..."
        ));

        let sync_source = req.source_instance.as_ref().map(|(inst, dir)| {
            (crate::coop::build_coop_sync_manifest(inst, dir), dir.clone())
        });
        let host_status = match coop
            .start_host_with_sync(
                actual_port,
                room_name.clone(),
                host_nick,
                req.try_upnp,
                Some(resolved_mc_ver.clone()),
                Some(engine_label.clone()),
                Some(loader_label.clone()),
                false,
                sync_source,
            )
            .await
        {
            Ok(st) => st,
            Err(e) => {
                self.stop_server();
                return Err(e);
            }
        };

        let connect_addr = format!("127.0.0.1:{actual_port}");
        if let Ok(mut st) = self.status.lock() {
            st.active = true;
            st.starting = false;
            st.local_connect_addr = Some(connect_addr);
        }

        Ok((self.snapshot(), host_status))
    }
}

fn push_log_to_status(st_arc: &Arc<Mutex<LocalServerStatus>>, line: String) {
    if let Ok(mut g) = st_arc.lock() {
        g.logs.push(line);
        if g.logs.len() > 140 {
            let drop_n = g.logs.len() - 140;
            g.logs.drain(0..drop_n);
        }
    }
}

pub fn extract_chat_command(line: &str) -> Option<(String, String)> {
    // Matches lines like "[12:00:00] [Server thread/INFO]: <Player> //wand" or "[Not Secure] <Player> /vanish"
    let lt = line.find('<')?;
    let gt = line[lt + 1..].find('>')? + lt + 1;
    let player = line[lt + 1..gt].trim();
    if player.is_empty() || player.contains(' ') {
        return None;
    }
    let msg = line[gt + 1..].trim();
    if msg.starts_with('/') {
        Some((player.to_string(), msg.to_string()))
    } else {
        None
    }
}

fn try_dispatch_custom_chat_command(
    line: &str,
    cmds_arc: &Arc<Mutex<Vec<CustomServerCommand>>>,
    vanish_arc: &Arc<Mutex<HashSet<String>>>,
    stdin_arc: &Arc<Mutex<Option<std::process::ChildStdin>>>,
    st_arc: &Arc<Mutex<LocalServerStatus>>,
) {
    let Some((player, msg)) = extract_chat_command(line) else {
        return;
    };
    let trigger = msg.split_whitespace().next().unwrap_or("").to_lowercase();
    let matched = cmds_arc
        .lock()
        .ok()
        .and_then(|list| {
            list.iter()
                .find(|c| c.enabled && c.trigger.trim().to_lowercase() == trigger)
                .cloned()
        });
    let Some(cmd_def) = matched else {
        return;
    };

    let actions: Vec<String> = if cmd_def.action.trim() == "__TOGGLE_VANISH__" {
        let now_vanished = if let Ok(mut set) = vanish_arc.lock() {
            if set.contains(&player) {
                set.remove(&player);
                false
            } else {
                set.insert(player.clone());
                true
            }
        } else {
            true
        };
        if now_vanished {
            vec![
                format!("effect give {player} minecraft:invisibility 999999 0 true"),
                format!("tellraw {player} {{\"text\":\"[Skyline] Невидимость (/vanish) включена\",\"color\":\"aqua\"}}"),
            ]
        } else {
            vec![
                format!("effect clear {player} minecraft:invisibility"),
                format!("tellraw {player} {{\"text\":\"[Skyline] Невидимость (/vanish) выключена\",\"color\":\"gray\"}}"),
            ]
        }
    } else {
        cmd_def
            .action
            .split([';', '\n'])
            .map(|s| s.trim().replace("{player}", &player))
            .filter(|s| !s.is_empty())
            .collect()
    };

    if let Ok(mut guard) = stdin_arc.lock() {
        if let Some(ref mut writer) = *guard {
            for act in actions {
                let _ = writeln!(writer, "{act}");
                push_log_to_status(st_arc, format!("[Skyline Cmd] {act}"));
            }
            let _ = writer.flush();
        }
    }
}

fn pick_available_port(preferred: u16) -> u16 {
    if TcpListener::bind(("0.0.0.0", preferred)).is_ok() {
        return preferred;
    }
    for candidate in (preferred.saturating_add(2))..=(preferred.saturating_add(40)) {
        if candidate != 25566 && TcpListener::bind(("0.0.0.0", candidate)).is_ok() {
            return candidate;
        }
    }
    TcpListener::bind(("0.0.0.0", 0))
        .ok()
        .and_then(|l| l.local_addr().ok())
        .map(|a| a.port())
        .unwrap_or(preferred)
}

fn write_eula_txt(dir: &Path) -> Result<(), String> {
    std::fs::write(dir.join("eula.txt"), "eula=true\n")
        .map_err(|e| format!("Не удалось записать eula.txt: {e}"))
}

pub fn upsert_server_properties(path: &Path, updates: &[(&str, &str)]) -> Result<(), String> {
    let existing = std::fs::read_to_string(path).unwrap_or_default();
    let mut lines: Vec<String> = existing.lines().map(str::to_string).collect();

    for (key, val) in updates {
        let prefix = format!("{key}=");
        let replacement = format!("{key}={val}");
        if let Some(slot) = lines.iter_mut().find(|l| l.trim_start().starts_with(&prefix)) {
            *slot = replacement;
        } else {
            lines.push(replacement);
        }
    }

    let out = if lines.is_empty() {
        String::new()
    } else {
        format!("{}\n", lines.join("\n"))
    };
    std::fs::write(path, out).map_err(|e| format!("Не удалось записать server.properties: {e}"))
}

pub fn upsert_horizon_server_toml(
    path: &Path,
    port: u16,
    online_mode: bool,
    motd: &str,
    world_name: &str,
    resources_dir: &Path,
) -> Result<(), String> {
    let raw = std::fs::read_to_string(path)
        .map_err(|e| format!("Не удалось прочитать server.toml: {e}"))?;
    let res_norm = resources_dir.to_string_lossy().replace('\\', "/");
    let escaped_motd = motd.replace('"', "'");
    let escaped_world = world_name.replace('"', "'");

    let mut out = Vec::new();
    let mut section = String::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            section = trimmed[1..trimmed.len() - 1].to_string();
            out.push(line.to_string());
            continue;
        }

        let updated = match (section.as_str(), trimmed) {
            ("server", t) if t.starts_with("port ") || t.starts_with("port=") => {
                Some(format!("port = {port}"))
            }
            ("server", t) if t.starts_with("online_mode ") || t.starts_with("online_mode=") => {
                Some(format!("online_mode = {online_mode}"))
            }
            ("server", t) if t.starts_with("motd ") || t.starts_with("motd=") => {
                Some(format!("motd = \"{escaped_motd}\""))
            }
            ("server", t) if t.starts_with("whitelist ") || t.starts_with("whitelist=") => {
                Some("whitelist = false".to_string())
            }
            ("world", t) if t.starts_with("name ") || t.starts_with("name=") => {
                Some(format!("name = \"{escaped_world}\""))
            }
            ("engine", t) if t.starts_with("resources ") || t.starts_with("resources=") => {
                Some(format!("resources = \"{res_norm}\""))
            }
            ("panel", t) if t.starts_with("bind ") || t.starts_with("bind=") => {
                Some("bind = \"\"".to_string())
            }
            _ => None,
        };
        out.push(updated.unwrap_or_else(|| line.to_string()));
    }

    std::fs::write(path, format!("{}\n", out.join("\n")))
        .map_err(|e| format!("Не удалось сохранить server.toml: {e}"))
}

async fn ensure_fabric_server_jar(
    client: &Client,
    srv_dir: &Path,
    mc_version: &str,
    loader_version: Option<&str>,
) -> Result<PathBuf, String> {
    let dest = srv_dir.join("fabric-server-launch.jar");
    if dest.is_file() && std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0) > 10_000 {
        return Ok(dest);
    }

    #[derive(Deserialize)]
    struct InstallerEntry {
        version: String,
        #[serde(default)]
        stable: bool,
    }

    let installers: Vec<InstallerEntry> = client
        .get("https://meta.fabricmc.net/v2/versions/installer")
        .send()
        .await
        .map_err(|e| format!("Ошибка запроса Fabric installer: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Fabric meta error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Ошибка парсинга Fabric installer JSON: {e}"))?;

    let installer_ver = installers
        .iter()
        .find(|i| i.stable)
        .or_else(|| installers.first())
        .map(|i| i.version.clone())
        .ok_or_else(|| "Не найдена версия Fabric Server Installer.".to_string())?;

    let loader_ver = match loader_version {
        Some(v) if !v.is_empty() => v.to_string(),
        _ => {
            let list = fetch_loader_versions(client, ModLoader::Fabric, mc_version).await?;
            list.into_iter().next().ok_or_else(|| {
                format!("Fabric недоступен для сервера Minecraft {mc_version}")
            })?
        }
    };

    let url = format!(
        "https://meta.fabricmc.net/v2/versions/loader/{mc_version}/{loader_ver}/{installer_ver}/server/jar"
    );
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Ошибка загрузки Fabric Server JAR: {e}"))?
        .error_for_status()
        .map_err(|e| format!("HTTP ошибка Fabric Server JAR: {e}"))?;
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения Fabric Server JAR: {e}"))?;
    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| format!("Не удалось сохранить fabric-server-launch.jar: {e}"))?;
    Ok(dest)
}

fn sync_server_mods(src_mods: &Path, dst_mods: &Path) -> (usize, Vec<String>) {
    let mut copied = 0usize;
    let mut skipped = Vec::new();
    let _ = std::fs::create_dir_all(dst_mods);
    let Ok(rd) = std::fs::read_dir(src_mods) else {
        return (0, skipped);
    };
    for ent in rd.flatten() {
        let path = ent.path();
        let name = ent.file_name().to_string_lossy().to_string();
        if !path.is_file() || !name.ends_with(".jar") {
            continue;
        }
        let lower = name.to_lowercase();
        if CLIENT_ONLY_MOD_PREFIXES.iter().any(|p| lower.starts_with(p)) {
            skipped.push(name);
            continue;
        }
        if std::fs::copy(&path, dst_mods.join(&name)).is_ok() {
            copied += 1;
        }
    }
    (copied, skipped)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_chat_command_parses_player_and_trigger() {
        assert_eq!(
            extract_chat_command("[20:45:10] [Server thread/INFO]: <Skyline> //wand"),
            Some(("Skyline".to_string(), "//wand".to_string()))
        );
        assert_eq!(
            extract_chat_command("[20:45:12] [Server thread/INFO]: [Not Secure] <Alex> /vanish"),
            Some(("Alex".to_string(), "/vanish".to_string()))
        );
        assert_eq!(
            extract_chat_command("[20:45:15] [Server thread/INFO]: <Alex> hello world"),
            None
        );
    }

    #[test]
    fn server_properties_preserves_and_updates_keys() {
        let tmp = std::env::temp_dir().join(format!("skyline-sp-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        let sp = tmp.join("server.properties");
        std::fs::write(&sp, "difficulty=hard\nonline-mode=true\nserver-port=25565\n").unwrap();
        upsert_server_properties(
            &sp,
            &[
                ("server-port", "25577"),
                ("online-mode", "false"),
                ("enforce-secure-profile", "false"),
            ],
        )
        .unwrap();
        let res = std::fs::read_to_string(&sp).unwrap();
        assert!(res.contains("difficulty=hard"));
        assert!(res.contains("server-port=25577"));
        assert!(res.contains("online-mode=false"));
        assert!(res.contains("enforce-secure-profile=false"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn horizon_toml_section_aware_update_keeps_api_bind() {
        let tmp = std::env::temp_dir().join(format!("skyline-ht-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&tmp).unwrap();
        let tp = tmp.join("server.toml");
        std::fs::write(
            &tp,
            "[server]\nport = 25565\nonline_mode = true\nmotd = \"old\"\n\n[world]\nname = \"w\"\n\n[engine]\nresources = \"\"\n\n[panel]\nbind = \"127.0.0.1:8130\"\n\n[api]\nbind = \"127.0.0.1:8131\"\n",
        )
        .unwrap();
        upsert_horizon_server_toml(
            &tp,
            25600,
            false,
            "MyRoom",
            "SkyWorld",
            Path::new(r"C:\horizon\.local\horizon-client\26.3"),
        )
        .unwrap();
        let res = std::fs::read_to_string(&tp).unwrap();
        assert!(res.contains("port = 25600"));
        assert!(res.contains("online_mode = false"));
        assert!(res.contains("motd = \"MyRoom\""));
        assert!(res.contains("name = \"SkyWorld\""));
        assert!(res.contains("resources = \"C:/horizon/.local/horizon-client/26.3\""));
        assert!(res.contains("[panel]\nbind = \"\""));
        assert!(res.contains("[api]\nbind = \"127.0.0.1:8131\""));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    #[ignore = "Starts real Java 1.21.4 dedicated server + Iroh P2P + real Minecraft 1.21.4 client"]
    async fn live_java_server_and_client_over_p2p() {
        let data_dir = crate::models::default_data_dir();
        let client = Client::builder().user_agent("SkylineLauncher/0.4").build().unwrap();

        let srv_mgr = ServerManager::new();
        let coop_host = CoopManager::new();
        let req = StartServerRequest {
            engine: GameEngine::Java,
            mc_version: "1.21.4".to_string(),
            loader: ModLoader::Vanilla,
            loader_version: None,
            horizon_channel: None,
            room_name: "P2PJavaRoom".to_string(),
            world_name: format!("test_p2p_java_{}", uuid::Uuid::new_v4().simple()),
            port: 25690,
            memory_mb: 1536,
            online_mode: false,
            try_upnp: false,
            mods_source_dir: None,
            copy_mods: false,
            gamemode: None,
            difficulty: None,
            pvp: None,
            max_players: None,
            view_distance: None,
            custom_commands: None,
            source_instance: None,
        };
        let (srv_st, host_st) = srv_mgr
            .start_and_host(&client, &data_dir, &coop_host, req, "HostJava".to_string())
            .await
            .expect("Java 1.21.4 server failed to start");
        assert!(srv_st.active);
        let code = host_st.room_code.clone().unwrap();
        let srv_dir_java = srv_st.server_dir.clone().unwrap();

        let coop_join = CoopManager::new();
        let join_st = coop_join.start_join(&code, Some(0)).await.unwrap();
        let proxy_addr = join_st.local_connect_addr.unwrap();

        let (tx, _rx) = std::sync::mpsc::channel();
        let mut join_inst = crate::config::create_instance_record(
            format!("__p2p_join_java_{}", uuid::Uuid::new_v4().simple()),
            "1.21.4".to_string(),
            ModLoader::Vanilla,
            None,
            1536,
            GameEngine::Java,
            None,
        );
        join_inst.window_width = Some(640);
        join_inst.window_height = Some(360);
        join_inst.auto_server = Some(proxy_addr.clone());
        let join_acc = crate::auth::create_offline_account("SkylineJoiner").unwrap();
        let plan = crate::minecraft::build_java_launch_plan(
            client.clone(),
            data_dir.clone(),
            join_inst,
            join_acc,
            tx,
        )
        .await
        .unwrap();
        println!("Java client game_args: {:?}", plan.game_args);

        let mut cmd = std::process::Command::new(&plan.java_exe);
        cmd.current_dir(&plan.inst_dir)
            .args(&plan.jvm_args)
            .arg(&plan.main_class)
            .args(&plan.game_args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let mut child = cmd.spawn().unwrap();

        let c_logs = Arc::new(Mutex::new(Vec::<String>::new()));
        let cl1 = c_logs.clone();
        if let Some(o) = child.stdout.take() {
            std::thread::spawn(move || {
                for l in BufReader::new(o).lines().map_while(Result::ok) {
                    if let Ok(mut g) = cl1.lock() {
                        g.push(l);
                    }
                }
            });
        }
        let cl2 = c_logs.clone();
        if let Some(e) = child.stderr.take() {
            std::thread::spawn(move || {
                for l in BufReader::new(e).lines().map_while(Result::ok) {
                    if let Ok(mut g) = cl2.lock() {
                        g.push(l);
                    }
                }
            });
        }

        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(45);
        let mut joined_ok = false;
        while std::time::Instant::now() < deadline {
            let s_joined = srv_mgr
                .snapshot()
                .logs
                .iter()
                .any(|l| l.contains("SkylineJoiner joined the game") || l.contains("UUID of player SkylineJoiner"));
            let c_bad = c_logs.lock().unwrap().iter().any(|l| {
                l.contains("End of stream") || l.contains("Конец потока") || l.contains("Connection refused")
            });
            if c_bad {
                let logs_txt = c_logs.lock().unwrap().join("\n");
                let _ = child.kill();
                srv_mgr.stop_server();
                panic!("Java client hit disconnect/EOF! Client logs:\n{logs_txt}");
            }
            if s_joined {
                joined_ok = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        }
        let _ = child.kill();
        let _ = child.wait();
        let _ = std::fs::remove_dir_all(&plan.inst_dir);
        let s_logs_dump = srv_mgr.snapshot().logs.join("\n");
        let c_logs_dump = c_logs.lock().unwrap().join("\n");
        coop_join.stop_join();
        coop_host.stop_host();
        srv_mgr.stop_server();
        let _ = std::fs::remove_dir_all(&srv_dir_java);
        assert!(
            joined_ok,
            "Java 1.21.4 client did not finish joining server over P2P.\nServer logs:\n{s_logs_dump}\nClient logs:\n{c_logs_dump}"
        );
        println!("Java 1.21.4 dedicated server + Iroh P2P + real Java client JOINED cleanly!\n{s_logs_dump}");
    }

    #[tokio::test]
    #[ignore = "Starts real Horizon 26.3 server + Iroh P2P + real Horizon client"]
    async fn live_horizon_server_and_client_over_p2p() {
        let data_dir = crate::models::default_data_dir();
        let client = Client::builder().user_agent("SkylineLauncher/0.4").build().unwrap();

        let h_srv_mgr = ServerManager::new();
        let h_host = CoopManager::new();
        let h_req = StartServerRequest {
            engine: GameEngine::RustHorizon,
            mc_version: "26.3".to_string(),
            loader: ModLoader::Vanilla,
            loader_version: None,
            horizon_channel: Some("nightly".to_string()),
            room_name: "P2PHorizonRoom".to_string(),
            world_name: format!("test_p2p_hz_{}", uuid::Uuid::new_v4().simple()),
            port: 25695,
            memory_mb: 2048,
            online_mode: false,
            try_upnp: false,
            mods_source_dir: None,
            copy_mods: false,
            gamemode: None,
            difficulty: None,
            pvp: None,
            max_players: None,
            view_distance: None,
            custom_commands: None,
            source_instance: None,
        };
        let (h_srv_st, h_host_st) = h_srv_mgr
            .start_and_host(&client, &data_dir, &h_host, h_req, "HostRust".to_string())
            .await
            .expect("Horizon server failed to start");
        let h_srv_dir = h_srv_st.server_dir.clone().unwrap();

        let h_join = CoopManager::new();
        let h_join_st = h_join
            .start_join(&h_host_st.room_code.unwrap(), Some(0))
            .await
            .unwrap();
        let h_proxy = h_join_st.local_connect_addr.unwrap();

        let horizon_root = resolve_horizon_root(&data_dir, Some("nightly")).unwrap();
        let res_dir = horizon_root.join(".local").join("horizon-client").join("26.3");
        let temp_h_inst = std::env::temp_dir().join(format!(
            "skyline-hp2p-client-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&temp_h_inst).unwrap();
        let mut h_cmd = std::process::Command::new(horizon_root.join("horizon-client.exe"));
        h_cmd
            .current_dir(&temp_h_inst)
            .args([
                "--resources",
                &res_dir.to_string_lossy(),
                "--name",
                "RustJoiner",
                "--width",
                "640",
                "--height",
                "360",
                "--server",
                &h_proxy,
                "--frames",
                "90",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        h_cmd.creation_flags(CREATE_NO_WINDOW);
        let out = tokio::task::spawn_blocking(move || h_cmd.output())
            .await
            .unwrap()
            .unwrap();
        let hs_logs = h_srv_mgr.snapshot().logs.join("\n");
        let hc_err = String::from_utf8_lossy(&out.stderr).to_string();

        h_join.stop_join();
        h_host.stop_host();
        h_srv_mgr.stop_server();
        let _ = std::fs::remove_dir_all(&temp_h_inst);
        let _ = std::fs::remove_dir_all(&h_srv_dir);

        println!("Horizon Server logs:\n{hs_logs}");
        println!("Horizon Client stderr:\n{hc_err}");
        assert!(
            hs_logs.contains("RustJoiner") || hs_logs.contains("joined the game"),
            "Horizon client did not reach Horizon server over P2P! Logs:\n{hs_logs}\nClient:\n{hc_err}"
        );
        assert!(
            !hc_err.contains("End of stream") && !hc_err.contains("Connection refused"),
            "Horizon client hit EOF/refused: {hc_err}"
        );
        println!("Horizon 26.3 server + Iroh P2P + real Horizon client JOINED cleanly!");
    }
}
