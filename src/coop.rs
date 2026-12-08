use base64::Engine as _;
use igd_next::aio::tokio::search_gateway;
use igd_next::{PortMappingProtocol, SearchOptions};
use iroh::endpoint::presets;
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayMode, RelayUrl, SecretKey, TransportAddr};
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

const SKYLINE_COOP_ALPN: &[u8] = b"skyline/mc-coop/1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoopTicket {
    pub v: u8,
    pub host_nick: String,
    pub room_name: String,
    pub endpoint_id: String,
    pub addrs: Vec<String>,
    pub relay_url: Option<String>,
    pub mc_port: u16,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub loader: Option<String>,
    /// Direct reachable TCP endpoints (`upnp_ip:port`, `lan_ip:port`) tried before QUIC P2P.
    #[serde(default)]
    pub direct_addrs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CoopHostStatus {
    pub active: bool,
    pub local_port: u16,
    pub room_code: Option<String>,
    pub upnp_addr: Option<String>,
    pub upnp_note: Option<String>,
    pub active_peers: usize,
    pub total_connections: usize,
    pub status_text: String,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub loader: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CoopJoinStatus {
    pub active: bool,
    pub host_nick: String,
    pub room_name: String,
    pub local_connect_addr: Option<String>,
    pub active_streams: usize,
    pub status_text: String,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub loader: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoopStateDto {
    pub host: CoopHostStatus,
    pub join: CoopJoinStatus,
}

pub struct CoopManager {
    host_status: Arc<Mutex<CoopHostStatus>>,
    join_status: Arc<Mutex<CoopJoinStatus>>,
    host_stop: Arc<Mutex<Option<watch::Sender<bool>>>>,
    join_stop: Arc<Mutex<Option<watch::Sender<bool>>>>,
    host_running: Arc<AtomicBool>,
    join_running: Arc<AtomicBool>,
}

impl Default for CoopManager {
    fn default() -> Self {
        Self::new()
    }
}

impl CoopManager {
    pub fn new() -> Self {
        Self {
            host_status: Arc::new(Mutex::new(CoopHostStatus {
                status_text: "Туннель не запущен".to_string(),
                ..Default::default()
            })),
            join_status: Arc::new(Mutex::new(CoopJoinStatus {
                status_text: "Нет активного подключения к другу".to_string(),
                ..Default::default()
            })),
            host_stop: Arc::new(Mutex::new(None)),
            join_stop: Arc::new(Mutex::new(None)),
            host_running: Arc::new(AtomicBool::new(false)),
            join_running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn snapshot(&self) -> CoopStateDto {
        let host = self
            .host_status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let join = self
            .join_status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        CoopStateDto { host, join }
    }

    pub fn stop_host(&self) {
        if let Ok(mut tx) = self.host_stop.lock() {
            if let Some(sender) = tx.take() {
                let _ = sender.send(true);
            }
        }
        self.host_running.store(false, Ordering::SeqCst);
        if let Ok(mut st) = self.host_status.lock() {
            *st = CoopHostStatus {
                status_text: "Комната закрыта".to_string(),
                ..Default::default()
            };
        }
    }

    pub fn stop_join(&self) {
        if let Ok(mut tx) = self.join_stop.lock() {
            if let Some(sender) = tx.take() {
                let _ = sender.send(true);
            }
        }
        self.join_running.store(false, Ordering::SeqCst);
        if let Ok(mut st) = self.join_status.lock() {
            *st = CoopJoinStatus {
                status_text: "Подключение разорвано".to_string(),
                ..Default::default()
            };
        }
    }

    #[allow(dead_code)]
    pub async fn start_host(
        &self,
        local_port: u16,
        room_name: String,
        host_nick: String,
        try_upnp: bool,
    ) -> Result<CoopHostStatus, String> {
        self.start_host_with_meta(local_port, room_name, host_nick, try_upnp, None, None, None, false)
            .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_host_with_meta(
        &self,
        local_port: u16,
        room_name: String,
        host_nick: String,
        try_upnp: bool,
        mc_version: Option<String>,
        engine: Option<String>,
        loader: Option<String>,
        require_listening: bool,
    ) -> Result<CoopHostStatus, String> {
        if require_listening && !probe_tcp_port_open(local_port).await {
            let detected = probe_local_minecraft_ports().await;
            let hint = if detected.is_empty() {
                "Откройте мир для сети в игре, нажмите кнопку поиска порта или запустите встроенный сервер ниже.".to_string()
            } else {
                format!(
                    "Сейчас активен локальный порт: {}. Нажмите иконку поиска порта или введите его вручную.",
                    detected
                        .iter()
                        .map(|p| p.to_string())
                        .collect::<Vec<_>>()
                        .join(", ")
                )
            };
            return Err(format!(
                "На порту {local_port} сейчас нет запущенного сервера или LAN-мира! {hint}"
            ));
        }

        self.stop_host();

        let (stop_tx, mut stop_rx) = watch::channel(false);
        if let Ok(mut g) = self.host_stop.lock() {
            *g = Some(stop_tx);
        }

        let transport_cfg = build_low_latency_transport_config();

        let secret_key = SecretKey::generate();
        let endpoint = Endpoint::builder(presets::N0)
            .secret_key(secret_key)
            .alpns(vec![SKYLINE_COOP_ALPN.to_vec()])
            .relay_mode(RelayMode::Default)
            .transport_config(transport_cfg)
            .bind()
            .await
            .map_err(|e| format!("Не удалось поднять P2P-узел Iroh: {e}"))?;

        let _ = tokio::time::timeout(std::time::Duration::from_secs(6), endpoint.online()).await;
        let ep_addr = endpoint.addr();
        let endpoint_id = endpoint.id().to_string();
        let addrs: Vec<String> = ep_addr.ip_addrs().map(|a| a.to_string()).collect();
        let relay_url = ep_addr.relay_urls().next().map(|u| u.to_string());

        let udp_ports: Vec<u16> = endpoint
            .bound_sockets()
            .into_iter()
            .filter_map(|s| match s {
                SocketAddr::V4(v4) => Some(v4.port()),
                SocketAddr::V6(_) => None,
            })
            .collect();

        let (upnp_addr, upnp_note) = if try_upnp {
            try_open_upnp_ports(local_port, &udp_ports).await
        } else {
            (None, Some("UPnP отключён — используется P2P-туннель Skyline".to_string()))
        };

        let mut direct_addrs: Vec<String> = Vec::new();
        if let Some(ref ext) = upnp_addr {
            direct_addrs.push(ext.clone());
        }
        if let Some(lan_ip) = detect_local_ipv4() {
            let lan_ep = format!("{lan_ip}:{local_port}");
            if !direct_addrs.contains(&lan_ep) {
                direct_addrs.push(lan_ep);
            }
        }

        let ticket = CoopTicket {
            v: 1,
            host_nick: host_nick.clone(),
            room_name: if room_name.trim().is_empty() {
                format!("Мир {}", host_nick)
            } else {
                room_name.trim().to_string()
            },
            endpoint_id,
            addrs,
            relay_url,
            mc_port: local_port,
            mc_version: mc_version.clone(),
            engine: engine.clone(),
            loader: loader.clone(),
            direct_addrs,
        };
        let encoded_ticket = encode_coop_ticket(&ticket)?;

        let status = CoopHostStatus {
            active: true,
            local_port,
            room_code: Some(encoded_ticket),
            upnp_addr,
            upnp_note,
            active_peers: 0,
            total_connections: 0,
            status_text: format!("Комната открыта! Друзья могут подключаться к локальному порту {local_port}."),
            mc_version,
            engine,
            loader,
        };

        if let Ok(mut st) = self.host_status.lock() {
            *st = status.clone();
        }
        self.host_running.store(true, Ordering::SeqCst);

        let host_status_arc = self.host_status.clone();
        let running_flag = self.host_running.clone();
        let active_peers = Arc::new(AtomicUsize::new(0));
        let total_conns = Arc::new(AtomicUsize::new(0));

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    changed = stop_rx.changed() => {
                        if changed.is_err() || *stop_rx.borrow() {
                            break;
                        }
                    }
                    incoming_opt = endpoint.accept() => {
                        let Some(incoming) = incoming_opt else {
                            break;
                        };
                        let accepting = match incoming.accept() {
                            Ok(a) => a,
                            Err(_) => continue,
                        };
                        let st_arc = host_status_arc.clone();
                        let peers_cnt = active_peers.clone();
                        let tot_cnt = total_conns.clone();
                        tokio::spawn(async move {
                            let Ok(conn) = accepting.await else { return; };
                            let cur = peers_cnt.fetch_add(1, Ordering::SeqCst) + 1;
                            if let Ok(mut g) = st_arc.lock() {
                                g.active_peers = cur;
                            }
                            loop {
                                match conn.accept_bi().await {
                                    Ok((mut send, mut recv)) => {
                                        let tot = tot_cnt.fetch_add(1, Ordering::SeqCst) + 1;
                                        if let Ok(mut g) = st_arc.lock() {
                                            g.total_connections = tot;
                                        }
                                        tokio::spawn(async move {
                                            match connect_local_game_port(local_port).await {
                                                Ok(tcp) => {
                                                    let _ = bridge_tcp_and_quic(tcp, &mut send, &mut recv).await;
                                                }
                                                Err(_) => {
                                                    let _ = send.reset(0u32.into());
                                                    let _ = recv.stop(0u32.into());
                                                }
                                            }
                                        });
                                    }
                                    Err(_) => break,
                                }
                            }
                            let left = peers_cnt.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
                            if let Ok(mut g) = st_arc.lock() {
                                g.active_peers = left;
                            }
                        });
                    }
                }
            }
            running_flag.store(false, Ordering::SeqCst);
            let _ = endpoint.close().await;
        });

        Ok(status)
    }

    pub async fn start_join(
        &self,
        room_code: &str,
        preferred_local_port: Option<u16>,
    ) -> Result<CoopJoinStatus, String> {
        self.stop_join();
        let ticket = decode_coop_ticket(room_code)?;
        let remote_addr = ticket_to_endpoint_addr(&ticket)?;

        let bind_port = preferred_local_port.unwrap_or(25566);
        let listener = match TcpListener::bind((Ipv4Addr::LOCALHOST, bind_port)).await {
            Ok(l) => l,
            Err(_) => TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
                .await
                .map_err(|e| format!("Не удалось открыть локальный порт туннеля: {e}"))?,
        };
        let actual_port = listener
            .local_addr()
            .map_err(|e| e.to_string())?
            .port();
        let local_connect_addr = format!("127.0.0.1:{actual_port}");

        // Fast-path: try direct TCP (LAN / UPnP public IP) before starting QUIC/relay overhead.
        if let Some(direct_target) = try_direct_tcp(&ticket.direct_addrs).await {
            let (stop_tx, mut stop_rx) = watch::channel(false);
            if let Ok(mut g) = self.join_stop.lock() {
                *g = Some(stop_tx);
            }
            let status = CoopJoinStatus {
                active: true,
                host_nick: ticket.host_nick.clone(),
                room_name: ticket.room_name.clone(),
                local_connect_addr: Some(local_connect_addr.clone()),
                active_streams: 0,
                status_text: format!(
                    "Прямое соединение без реле (минимальный пинг)! Адрес: 127.0.0.1:{actual_port}"
                ),
                mc_version: ticket.mc_version.clone(),
                engine: ticket.engine.clone(),
                loader: ticket.loader.clone(),
            };
            if let Ok(mut st) = self.join_status.lock() {
                *st = status.clone();
            }
            self.join_running.store(true, Ordering::SeqCst);

            let join_status_arc = self.join_status.clone();
            let running_flag = self.join_running.clone();
            let active_streams = Arc::new(AtomicUsize::new(0));

            tokio::spawn(async move {
                loop {
                    tokio::select! {
                        changed = stop_rx.changed() => {
                            if changed.is_err() || *stop_rx.borrow() {
                                break;
                            }
                        }
                        accept_res = listener.accept() => {
                            let Ok((tcp_in, _)) = accept_res else { break; };
                            let st_arc = join_status_arc.clone();
                            let streams_cnt = active_streams.clone();
                            tokio::spawn(async move {
                                let Ok(tcp_out) = TcpStream::connect(direct_target).await else { return; };
                                let _ = tcp_in.set_nodelay(true);
                                let _ = tcp_out.set_nodelay(true);
                                let cur = streams_cnt.fetch_add(1, Ordering::SeqCst) + 1;
                                if let Ok(mut g) = st_arc.lock() {
                                    g.active_streams = cur;
                                }
                                let _ = bridge_tcp_pair(tcp_in, tcp_out).await;
                                let left = streams_cnt.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
                                if let Ok(mut g) = st_arc.lock() {
                                    g.active_streams = left;
                                }
                            });
                        }
                    }
                }
                running_flag.store(false, Ordering::SeqCst);
            });

            return Ok(status);
        }

        let transport_cfg = build_low_latency_transport_config();

        let endpoint = Endpoint::builder(presets::N0)
            .secret_key(SecretKey::generate())
            .alpns(vec![SKYLINE_COOP_ALPN.to_vec()])
            .relay_mode(RelayMode::Default)
            .transport_config(transport_cfg)
            .bind()
            .await
            .map_err(|e| format!("Не удалось создать клиент P2P Iroh: {e}"))?;

        let _ = tokio::time::timeout(std::time::Duration::from_secs(6), endpoint.online()).await;
        let conn = endpoint
            .connect(remote_addr.clone(), SKYLINE_COOP_ALPN)
            .await
            .map_err(|e| format!("Не удалось подключиться к комнате друга: {e}"))?;

        let (stop_tx, mut stop_rx) = watch::channel(false);
        if let Ok(mut g) = self.join_stop.lock() {
            *g = Some(stop_tx);
        }

        let status = CoopJoinStatus {
            active: true,
            host_nick: ticket.host_nick.clone(),
            room_name: ticket.room_name.clone(),
            local_connect_addr: Some(local_connect_addr.clone()),
            active_streams: 0,
            status_text: format!(
                "Туннель к {} активен! Заходите в Minecraft на адрес {}",
                ticket.host_nick, local_connect_addr
            ),
            mc_version: ticket.mc_version.clone(),
            engine: ticket.engine.clone(),
            loader: ticket.loader.clone(),
        };
        if let Ok(mut st) = self.join_status.lock() {
            *st = status.clone();
        }
        self.join_running.store(true, Ordering::SeqCst);

        let join_status_arc = self.join_status.clone();
        let running_flag = self.join_running.clone();
        let active_streams = Arc::new(AtomicUsize::new(0));

        tokio::spawn(async move {
            let mut active_conn = conn;
            loop {
                tokio::select! {
                    changed = stop_rx.changed() => {
                        if changed.is_err() || *stop_rx.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        let Ok((tcp, _)) = accept_res else { break; };
                        let need_reconnect = active_conn.close_reason().is_some();
                        if need_reconnect {
                            if let Ok(new_conn) = endpoint.connect(remote_addr.clone(), SKYLINE_COOP_ALPN).await {
                                active_conn = new_conn;
                            }
                        }
                        let (mut send, mut recv) = match active_conn.open_bi().await {
                            Ok(pair) => pair,
                            Err(_) => {
                                // Try one automatic reconnect if remote endpoint restarted/idle-closed
                                match endpoint.connect(remote_addr.clone(), SKYLINE_COOP_ALPN).await {
                                    Ok(new_conn) => {
                                        active_conn = new_conn;
                                        match active_conn.open_bi().await {
                                            Ok(pair) => pair,
                                            Err(_) => continue,
                                        }
                                    }
                                    Err(_) => continue,
                                }
                            }
                        };
                        let st_arc = join_status_arc.clone();
                        let streams_cnt = active_streams.clone();
                        tokio::spawn(async move {
                            let cur = streams_cnt.fetch_add(1, Ordering::SeqCst) + 1;
                            if let Ok(mut g) = st_arc.lock() {
                                g.active_streams = cur;
                            }
                            let _ = bridge_tcp_and_quic(tcp, &mut send, &mut recv).await;
                            let left = streams_cnt.fetch_sub(1, Ordering::SeqCst).saturating_sub(1);
                            if let Ok(mut g) = st_arc.lock() {
                                g.active_streams = left;
                            }
                        });
                    }
                }
            }
            running_flag.store(false, Ordering::SeqCst);
            let _ = endpoint.close().await;
        });

        Ok(status)
    }
}

pub async fn probe_tcp_port_open(port: u16) -> bool {
    tokio::time::timeout(
        std::time::Duration::from_millis(350),
        connect_local_game_port(port),
    )
    .await
    .map(|r| r.is_ok())
    .unwrap_or(false)
}

async fn connect_local_game_port(port: u16) -> Result<TcpStream, std::io::Error> {
    let v4 = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let stream = match TcpStream::connect(v4).await {
        Ok(s) => s,
        Err(v4_err) => {
            let v6 = SocketAddr::new(IpAddr::V6(Ipv6Addr::LOCALHOST), port);
            TcpStream::connect(v6).await.map_err(|_| v4_err)?
        }
    };
    let _ = stream.set_nodelay(true);
    Ok(stream)
}

fn build_low_latency_transport_config() -> iroh::endpoint::QuicTransportConfig {
    let mut builder = iroh::endpoint::QuicTransportConfig::builder()
        .initial_rtt(std::time::Duration::from_millis(45))
        .initial_mtu(1280)
        .keep_alive_interval(std::time::Duration::from_secs(2))
        .default_path_keep_alive_interval(std::time::Duration::from_secs(2))
        .enable_segmentation_offload(true)
        .send_window(8 * 1024 * 1024);
    if let Ok(srw) = iroh::endpoint::VarInt::from_u64(4 * 1024 * 1024) {
        builder = builder.stream_receive_window(srw);
    }
    if let Ok(rw) = iroh::endpoint::VarInt::from_u64(16 * 1024 * 1024) {
        builder = builder.receive_window(rw);
    }
    builder.build()
}

async fn try_direct_tcp(addrs: &[String]) -> Option<SocketAddr> {
    if addrs.is_empty() {
        return None;
    }
    let futs = addrs.iter().filter_map(|raw| {
        let sock: SocketAddr = raw.parse().ok()?;
        Some(async move {
            tokio::time::timeout(
                std::time::Duration::from_millis(400),
                TcpStream::connect(sock),
            )
            .await
            .ok()?
            .ok()
            .map(|_| sock)
        })
    });
    let results = futures::future::join_all(futs).await;
    results.into_iter().flatten().next()
}

async fn bridge_tcp_pair(a: TcpStream, b: TcpStream) -> Result<(), std::io::Error> {
    let (mut ar, mut aw) = a.into_split();
    let (mut br, mut bw) = b.into_split();
    let up = async {
        let res = relay_low_latency(&mut ar, &mut bw).await;
        let _ = bw.shutdown().await;
        res
    };
    let down = async {
        let res = relay_low_latency(&mut br, &mut aw).await;
        let _ = aw.shutdown().await;
        res
    };
    let (r1, r2) = tokio::join!(up, down);
    r1.and(r2).map(|_| ())
}

/// Copies stream data with a 32 KiB buffer and immediate flush after each read
/// so small Minecraft tick/movement packets are never delayed by buffering.
async fn relay_low_latency<R, W>(reader: &mut R, writer: &mut W) -> Result<u64, std::io::Error>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buf = vec![0u8; 32 * 1024];
    let mut total = 0u64;
    loop {
        let n = reader.read(&mut buf).await?;
        if n == 0 {
            return Ok(total);
        }
        writer.write_all(&buf[..n]).await?;
        writer.flush().await?;
        total += n as u64;
    }
}

async fn bridge_tcp_and_quic(
    tcp: TcpStream,
    send: &mut iroh::endpoint::SendStream,
    recv: &mut iroh::endpoint::RecvStream,
) -> Result<(), std::io::Error> {
    let _ = tcp.set_nodelay(true);
    let (mut tcp_r, mut tcp_w) = tcp.into_split();

    let up = async {
        let res = relay_low_latency(&mut tcp_r, send).await;
        match &res {
            Ok(_) => {
                let _ = send.flush().await;
                let _ = send.finish();
            }
            Err(_) => {
                let _ = send.reset(0u32.into());
            }
        }
        res
    };
    let down = async {
        let res = relay_low_latency(recv, &mut tcp_w).await;
        let _ = tcp_w.flush().await;
        let _ = tcp_w.shutdown().await;
        res
    };

    let (r1, r2) = tokio::join!(up, down);
    r1.and(r2).map(|_| ())
}

pub fn encode_coop_ticket(ticket: &CoopTicket) -> Result<String, String> {
    let json = serde_json::to_vec(ticket).map_err(|e| e.to_string())?;
    Ok(format!(
        "SKY1-{}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(json)
    ))
}

pub fn decode_coop_ticket(raw: &str) -> Result<CoopTicket, String> {
    let trimmed = raw.trim();
    let payload = trimmed.strip_prefix("SKY1-").unwrap_or(trimmed);
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .or_else(|_| base64::engine::general_purpose::STANDARD.decode(payload))
        .map_err(|_| "Неверный формат кода комнаты SKY1-...".to_string())?;
    serde_json::from_slice::<CoopTicket>(&bytes)
        .map_err(|_| "Не удалось прочитать данные комнаты друга.".to_string())
}

fn ticket_to_endpoint_addr(ticket: &CoopTicket) -> Result<EndpointAddr, String> {
    let eid: EndpointId = ticket
        .endpoint_id
        .parse()
        .map_err(|_| "Некорректный ID узла в коде комнаты.".to_string())?;
    let mut parts: Vec<TransportAddr> = Vec::new();
    for a in &ticket.addrs {
        if let Ok(sock) = a.parse::<SocketAddr>() {
            parts.push(TransportAddr::Ip(sock));
        }
    }
    if let Some(ref rel) = ticket.relay_url {
        if let Ok(r) = rel.parse::<RelayUrl>() {
            parts.push(TransportAddr::Relay(r));
        }
    }
    Ok(EndpointAddr::from_parts(eid, parts))
}

fn detect_local_ipv4() -> Option<Ipv4Addr> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect("8.8.8.8:80").ok()?;
    match sock.local_addr().ok()?.ip() {
        IpAddr::V4(v4) => Some(v4),
        IpAddr::V6(_) => None,
    }
}

async fn try_open_upnp_ports(
    tcp_port: u16,
    udp_ports: &[u16],
) -> (Option<String>, Option<String>) {
    let Some(local_v4) = detect_local_ipv4() else {
        return (None, Some("Локальный IPv4 не определён — работает P2P Iroh".to_string()));
    };
    let mut opts = SearchOptions::default();
    opts.timeout = Some(std::time::Duration::from_secs(2));
    match search_gateway(opts).await {
        Ok(gw) => {
            // Also forward Iroh UDP hole-punch ports so QUIC traffic goes direct P2P without relay
            for &up in udp_ports.iter().take(4) {
                let udp_sock = SocketAddr::new(IpAddr::V4(local_v4), up);
                let _ = gw
                    .add_port(
                        PortMappingProtocol::UDP,
                        up,
                        udp_sock,
                        3600,
                        "Skyline Launcher P2P",
                    )
                    .await;
            }
            let local_sock = SocketAddr::new(IpAddr::V4(local_v4), tcp_port);
            match gw
                .add_port(
                    PortMappingProtocol::TCP,
                    tcp_port,
                    local_sock,
                    3600,
                    "Skyline Launcher Co-op",
                )
                .await
            {
                Ok(()) => match gw.get_external_ip().await {
                    Ok(ext_ip) => (
                        Some(format!("{ext_ip}:{tcp_port}")),
                        Some("UPnP порт и P2P UDP автоматически открыты на роутере".to_string()),
                    ),
                    Err(_) => (None, Some("UPnP проброс создан, но внешний IP скрыт провайдером".to_string())),
                },
                Err(e) => (None, Some(format!("UPnP недоступен ({e}) — работает P2P Iroh"))),
            }
        }
        Err(_) => (None, Some("Роутер не отвечает по UPnP — работает P2P-туннель Iroh".to_string())),
    }
}

/// Checks if a local port on 127.0.0.1 (like Minecraft LAN/Horizon server) is accepting TCP connections.
pub async fn probe_local_minecraft_ports() -> Vec<u16> {
    let candidates = [25565u16, 25566, 25567, 25568, 25570];
    let mut open = Vec::new();
    for p in candidates {
        if tokio::time::timeout(
            std::time::Duration::from_millis(120),
            TcpStream::connect((Ipv4Addr::LOCALHOST, p)),
        )
        .await
        .map(|r| r.is_ok())
        .unwrap_or(false)
        {
            open.push(p);
        }
    }
    open
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncReadExt;

    #[test]
    fn ticket_roundtrip() {
        let t = CoopTicket {
            v: 1,
            host_nick: "Steve".to_string(),
            room_name: "Skyline World".to_string(),
            endpoint_id: SecretKey::generate().public().to_string(),
            addrs: vec!["127.0.0.1:41234".to_string()],
            relay_url: None,
            mc_port: 25565,
            mc_version: Some("1.21.4".to_string()),
            engine: Some("Java".to_string()),
            loader: Some("Fabric".to_string()),
            direct_addrs: vec!["192.168.1.10:25565".to_string()],
        };
        let code = encode_coop_ticket(&t).unwrap();
        assert!(code.starts_with("SKY1-"));
        let decoded = decode_coop_ticket(&code).unwrap();
        assert_eq!(decoded.host_nick, "Steve");
        assert_eq!(decoded.mc_port, 25565);
        assert_eq!(decoded.direct_addrs, vec!["192.168.1.10:25565".to_string()]);
    }

    #[tokio::test]
    async fn p2p_iroh_tcp_tunnel_roundtrip() {
        // Spawn a local TCP echo server pretending to be Minecraft LAN host
        let echo_listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let echo_port = echo_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = echo_listener.accept().await {
                tokio::spawn(async move {
                    let mut buf = [0u8; 64];
                    if let Ok(n) = sock.read(&mut buf).await {
                        let _ = sock.write_all(&buf[..n]).await;
                    }
                });
            }
        });

        let host_mgr = CoopManager::new();
        let host_st = host_mgr
            .start_host(echo_port, "TestRoom".into(), "HostUser".into(), false)
            .await
            .unwrap();
        let room_code = host_st.room_code.unwrap();

        let join_mgr = CoopManager::new();
        let join_st = join_mgr.start_join(&room_code, Some(0)).await.unwrap();
        let local_addr = join_st.local_connect_addr.unwrap();

        let mut client = TcpStream::connect(&local_addr).await.unwrap();
        client.write_all(b"HELLO_MINECRAFT").await.unwrap();
        client.shutdown().await.unwrap();
        let mut resp = Vec::new();
        client.read_to_end(&mut resp).await.unwrap();
        assert_eq!(resp, b"HELLO_MINECRAFT");

        join_mgr.stop_join();
        host_mgr.stop_host();
    }

    #[tokio::test]
    async fn p2p_iroh_interactive_keepalive_tunnel() {
        // Simulates Minecraft keep-alive TCP framing (multiple request/response pairs
        // over a single open TCP socket WITHOUT calling shutdown between packets).
        let mc_listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let mc_port = mc_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = mc_listener.accept().await {
                let _ = sock.set_nodelay(true);
                tokio::spawn(async move {
                    let mut len_buf = [0u8; 4];
                    while sock.read_exact(&mut len_buf).await.is_ok() {
                        let len = u32::from_be_bytes(len_buf) as usize;
                        let mut payload = vec![0u8; len];
                        if sock.read_exact(&mut payload).await.is_err() {
                            break;
                        }
                        let mut reply = Vec::with_capacity(4 + payload.len());
                        reply.extend_from_slice(b"ACK:");
                        reply.extend_from_slice(&payload);
                        let reply_len = (reply.len() as u32).to_be_bytes();
                        if sock.write_all(&reply_len).await.is_err() {
                            break;
                        }
                        if sock.write_all(&reply).await.is_err() {
                            break;
                        }
                        let _ = sock.flush().await;
                    }
                });
            }
        });

        let host_mgr = CoopManager::new();
        let host_st = host_mgr
            .start_host(mc_port, "InteractiveRoom".into(), "Steve".into(), false)
            .await
            .unwrap();
        let room_code = host_st.room_code.unwrap();

        let join_mgr = CoopManager::new();
        let join_st = join_mgr.start_join(&room_code, Some(0)).await.unwrap();
        let local_addr = join_st.local_connect_addr.unwrap();

        let mut client = TcpStream::connect(&local_addr).await.unwrap();
        let _ = client.set_nodelay(true);

        for msg in [b"MC_HANDSHAKE_STATUS".as_slice(), b"MC_PING_12345".as_slice(), b"MC_PLAY_KEEPALIVE".as_slice()] {
            let l = (msg.len() as u32).to_be_bytes();
            client.write_all(&l).await.unwrap();
            client.write_all(msg).await.unwrap();
            client.flush().await.unwrap();

            let mut rlen_buf = [0u8; 4];
            tokio::time::timeout(
                std::time::Duration::from_secs(5),
                client.read_exact(&mut rlen_buf),
            )
            .await
            .expect("Timed out waiting for interactive P2P response")
            .unwrap();
            let rlen = u32::from_be_bytes(rlen_buf) as usize;
            let mut rbuf = vec![0u8; rlen];
            client.read_exact(&mut rbuf).await.unwrap();

            let mut expected = b"ACK:".to_vec();
            expected.extend_from_slice(msg);
            assert_eq!(rbuf, expected);
        }

        let snap = host_mgr.snapshot();
        assert!(snap.host.active);
        assert!(snap.host.total_connections >= 1);

        drop(client);
        join_mgr.stop_join();
        host_mgr.stop_host();
    }

    #[tokio::test]
    #[ignore]
    async fn live_p2p_iroh_relay_tunnel() {
        // Forces NAT traversal strictly through the public Iroh N0 Relay (strips direct IP addrs).
        let mc_listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let mc_port = mc_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = mc_listener.accept().await {
                let _ = sock.set_nodelay(true);
                tokio::spawn(async move {
                    let mut buf = [0u8; 128];
                    if let Ok(n) = sock.read(&mut buf).await {
                        let _ = sock.write_all(&buf[..n]).await;
                        let _ = sock.flush().await;
                    }
                });
            }
        });

        let host_mgr = CoopManager::new();
        let host_st = host_mgr
            .start_host(mc_port, "RelayRoom".into(), "RelayHost".into(), false)
            .await
            .unwrap();
        let mut ticket = decode_coop_ticket(&host_st.room_code.unwrap()).unwrap();
        assert!(
            ticket.relay_url.is_some(),
            "Iroh endpoint did not acquire a public relay URL within 6s"
        );
        // Remove all direct IP addresses so the client MUST route via the public relay server.
        ticket.addrs.clear();
        let relay_only_code = encode_coop_ticket(&ticket).unwrap();

        let join_mgr = CoopManager::new();
        let join_st = join_mgr
            .start_join(&relay_only_code, Some(0))
            .await
            .expect("Failed to connect to host via public Iroh relay");
        let local_addr = join_st.local_connect_addr.unwrap();

        let mut client = TcpStream::connect(&local_addr).await.unwrap();
        client.write_all(b"RELAY_PING_OK").await.unwrap();
        client.flush().await.unwrap();

        let mut resp = [0u8; 13];
        tokio::time::timeout(
            std::time::Duration::from_secs(10),
            client.read_exact(&mut resp),
        )
        .await
        .expect("Timed out waiting for relay-only P2P echo")
        .unwrap();
        assert_eq!(&resp, b"RELAY_PING_OK");

        join_mgr.stop_join();
        host_mgr.stop_host();
    }
}
