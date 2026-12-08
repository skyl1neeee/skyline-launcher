import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ProfileRow {
  id: string;
  username: string;
  mc_uuid: string;
  avatar_url: string | null;
}

interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: string;
  note: string;
  room_code: string | null;
  created_at: string;
  updated_at: string;
}

interface LobbyRow {
  user_id: string;
  status: string;
  room_name: string;
  room_code: string | null;
  mc_version: string | null;
  engine: string | null;
  loader: string | null;
  players_count: number;
  max_players: number;
  updated_at: string;
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function computeEffectiveStatus(lobby?: LobbyRow): {
  status: string;
  room_name: string | null;
  room_code: string | null;
  mc_version: string | null;
  engine: string | null;
  loader: string | null;
  players_count: number;
  max_players: number;
} {
  if (!lobby) {
    return {
      status: "offline",
      room_name: null,
      room_code: null,
      mc_version: null,
      engine: null,
      loader: null,
      players_count: 0,
      max_players: 0,
    };
  }

  const ageMs = Date.now() - Date.parse(lobby.updated_at || "");
  if (lobby.status === "hosting" && lobby.room_code && ageMs <= 4 * 60 * 60 * 1000) {
    return {
      status: "hosting",
      room_name: lobby.room_name || null,
      room_code: lobby.room_code,
      mc_version: lobby.mc_version,
      engine: lobby.engine,
      loader: lobby.loader,
      players_count: lobby.players_count ?? 1,
      max_players: lobby.max_players ?? 20,
    };
  }
  if (
    (lobby.status === "online" || lobby.status === "playing") &&
    ageMs <= 5 * 60 * 1000
  ) {
    return {
      status: lobby.status,
      room_name: null,
      room_code: null,
      mc_version: lobby.mc_version,
      engine: lobby.engine,
      loader: lobby.loader,
      players_count: 1,
      max_players: 0,
    };
  }
  return {
    status: "offline",
    room_name: null,
    room_code: null,
    mc_version: null,
    engine: null,
    loader: null,
    players_count: 0,
    max_players: 0,
  };
}

async function fetchFriendLists(admin: ReturnType<typeof createClient>, meId: string) {
  const { data: rows, error } = await admin
    .from("friendships")
    .select("id, requester_id, addressee_id, status, note, room_code, created_at, updated_at")
    .or(`requester_id.eq.${meId},addressee_id.eq.${meId}`)
    .neq("status", "declined")
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(`Ошибка чтения списка друзей: ${error.message}`);
  }

  const allRows = (rows ?? []) as FriendshipRow[];
  const peerIds = Array.from(
    new Set(
      allRows.map((r) => (r.requester_id === meId ? r.addressee_id : r.requester_id))
    )
  );

  const profileMap = new Map<string, ProfileRow>();
  const lobbyMap = new Map<string, LobbyRow>();
  if (peerIds.length > 0) {
    const [{ data: profs, error: profErr }, { data: lobbies }] = await Promise.all([
      admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .in("id", peerIds),
      admin
        .from("active_lobbies")
        .select(
          "user_id, status, room_name, room_code, mc_version, engine, loader, players_count, max_players, updated_at"
        )
        .in("user_id", peerIds),
    ]);
    if (profErr) {
      throw new Error(`Ошибка чтения профилей друзей: ${profErr.message}`);
    }
    for (const p of (profs ?? []) as ProfileRow[]) {
      profileMap.set(p.id, p);
    }
    for (const l of (lobbies ?? []) as LobbyRow[]) {
      lobbyMap.set(l.user_id, l);
    }
  }

  const friends = [];
  const incoming = [];
  const outgoing = [];

  for (const r of allRows) {
    const isRequester = r.requester_id === meId;
    const peerId = isRequester ? r.addressee_id : r.requester_id;
    const prof = profileMap.get(peerId);
    if (!prof) continue;

    const live =
      r.status === "accepted"
        ? computeEffectiveStatus(lobbyMap.get(peerId))
        : {
            status: "offline",
            room_name: null,
            room_code: r.room_code,
            mc_version: null,
            engine: null,
            loader: null,
            players_count: 0,
            max_players: 0,
          };

    const dto = {
      friendship_id: r.id,
      user_id: prof.id,
      username: prof.username,
      mc_uuid: prof.mc_uuid,
      avatar_url: prof.avatar_url,
      note: r.note || "",
      room_code: live.room_code ?? r.room_code,
      status: live.status,
      room_name: live.room_name,
      mc_version: live.mc_version,
      engine: live.engine,
      loader: live.loader,
      players_count: live.players_count,
      max_players: live.max_players,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };

    if (r.status === "accepted") {
      friends.push(dto);
    } else if (r.status === "pending") {
      if (isRequester) {
        outgoing.push(dto);
      } else {
        incoming.push(dto);
      }
    }
  }

  return { friends, incoming, outgoing };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResp({ ok: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) {
    return jsonResp({ ok: false, error: "Supabase runtime env missing" }, 500);
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonResp({ ok: false, error: "Войдите в единый профиль БД." }, 401);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResp(
      { ok: false, error: "Сессия истекла, войдите в аккаунт снова." },
      401
    );
  }
  const meId = userData.user.id;

  try {
    const body = await req.json();
    const action = String(body.action ?? "").trim();

    if (action === "list") {
      const lists = await fetchFriendLists(admin, meId);
      return jsonResp({ ok: true, ...lists });
    }

    if (action === "lookup") {
      const targetName = String(body.username ?? "").trim();
      if (!targetName) {
        return jsonResp({ ok: false, error: "Введите ник игрока." }, 400);
      }
      const { data: matches } = await admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .ilike("username", `%${targetName}%`)
        .neq("id", meId)
        .order("username", { ascending: true })
        .limit(12);

      const rows = (matches ?? []) as ProfileRow[];
      const exact = rows.find(
        (r) => r.username.toLowerCase() === targetName.toLowerCase()
      );
      const primary = exact ?? rows[0] ?? null;

      return jsonResp({
        ok: true,
        exists: primary !== null,
        profile: primary,
        profiles: rows,
      });
    }

    if (action === "send") {
      const targetName = String(body.target_username ?? "").trim();
      const note = String(body.note ?? "").trim().slice(0, 120);
      const roomCodeRaw = typeof body.room_code === "string" ? body.room_code.trim() : "";
      const roomCode = roomCodeRaw ? roomCodeRaw.slice(0, 512) : null;

      if (!targetName) {
        return jsonResp({ ok: false, error: "Введите ник игрока." }, 400);
      }

      const [{ data: target }, { data: meProf }] = await Promise.all([
        admin
          .from("launcher_profiles")
          .select("id, username")
          .ilike("username", targetName)
          .maybeSingle(),
        admin
          .from("launcher_profiles")
          .select("id, username")
          .eq("id", meId)
          .maybeSingle(),
      ]);

      if (!target) {
        return jsonResp(
          {
            ok: false,
            error: `Игрок «${targetName}» не найден в базе данных. Он должен сначала войти в лаунчер.`,
          },
          404
        );
      }

      if (target.id === meId) {
        return jsonResp(
          { ok: false, error: "Нельзя отправить заявку в друзья самому себе." },
          400
        );
      }

      const { data: existing } = await admin
        .from("friendships")
        .select("id, requester_id, addressee_id, status")
        .or(
          `and(requester_id.eq.${meId},addressee_id.eq.${target.id}),and(requester_id.eq.${target.id},addressee_id.eq.${meId})`
        )
        .maybeSingle();

      let message = `Запрос дружбы отправлен игроку «${target.username}»!`;
      let notifKind: "friend_request" | "friend_accepted" = "friend_request";

      if (existing) {
        if (existing.status === "accepted") {
          return jsonResp(
            { ok: false, error: `Игрок «${target.username}» уже у вас в друзьях.` },
            409
          );
        }
        if (existing.status === "pending") {
          if (existing.requester_id === meId) {
            return jsonResp(
              {
                ok: false,
                error: `Запрос дружбы игроку «${target.username}» уже отправлен.`,
              },
              409
            );
          }
          const { error: accErr } = await admin
            .from("friendships")
            .update({
              status: "accepted",
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
          if (accErr) {
            return jsonResp({ ok: false, error: accErr.message }, 400);
          }
          message = `У вас уже была входящая заявка от «${target.username}» — дружба подтверждена!`;
          notifKind = "friend_accepted";
        } else {
          const { error: updErr } = await admin
            .from("friendships")
            .update({
              requester_id: meId,
              addressee_id: target.id,
              status: "pending",
              note,
              room_code: roomCode,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
          if (updErr) {
            return jsonResp({ ok: false, error: updErr.message }, 400);
          }
        }
      } else {
        const { error: insErr } = await admin.from("friendships").insert({
          requester_id: meId,
          addressee_id: target.id,
          status: "pending",
          note,
          room_code: roomCode,
        });
        if (insErr) {
          return jsonResp({ ok: false, error: insErr.message }, 400);
        }
      }

      const senderName = meProf?.username ?? "Игрок";
      await admin.from("friend_notifications").insert({
        recipient_id: target.id,
        sender_id: meId,
        sender_username: senderName,
        kind: notifKind,
        title:
          notifKind === "friend_accepted"
            ? `${senderName} принял(а) заявку`
            : `Новая заявка в друзья`,
        message:
          notifKind === "friend_accepted"
            ? `Вы теперь друзья с ${senderName}`
            : `${senderName} хочет добавить вас в друзья`,
      });

      const lists = await fetchFriendLists(admin, meId);
      return jsonResp({ ok: true, message, ...lists });
    }

    if (action === "respond") {
      const friendshipId = String(body.friendship_id ?? "").trim();
      const accept = Boolean(body.accept);
      if (!friendshipId) {
        return jsonResp({ ok: false, error: "Не указан friendship_id." }, 400);
      }

      const { data: row } = await admin
        .from("friendships")
        .select("id, requester_id, addressee_id, status")
        .eq("id", friendshipId)
        .maybeSingle();

      if (!row) {
        return jsonResp({ ok: false, error: "Заявка не найдена." }, 404);
      }
      if (row.addressee_id !== meId) {
        return jsonResp(
          { ok: false, error: "Вы можете отвечать только на свои входящие заявки." },
          403
        );
      }

      if (accept) {
        const { error: updErr } = await admin
          .from("friendships")
          .update({
            status: "accepted",
            updated_at: new Date().toISOString(),
          })
          .eq("id", friendshipId);
        if (updErr) {
          return jsonResp({ ok: false, error: updErr.message }, 400);
        }
        const { data: meProf } = await admin
          .from("launcher_profiles")
          .select("username")
          .eq("id", meId)
          .maybeSingle();
        const senderName = meProf?.username ?? "Игрок";
        await admin.from("friend_notifications").insert({
          recipient_id: row.requester_id,
          sender_id: meId,
          sender_username: senderName,
          kind: "friend_accepted",
          title: `${senderName} теперь в друзьях`,
          message: `${senderName} принял(а) вашу заявку в друзья`,
        });
      } else {
        const { error: delErr } = await admin
          .from("friendships")
          .delete()
          .eq("id", friendshipId);
        if (delErr) {
          return jsonResp({ ok: false, error: delErr.message }, 400);
        }
      }

      const lists = await fetchFriendLists(admin, meId);
      return jsonResp({
        ok: true,
        message: accept ? "Заявка в друзья принята!" : "Заявка отклонена.",
        ...lists,
      });
    }

    if (action === "remove") {
      const friendshipId = String(body.friendship_id ?? "").trim();
      if (!friendshipId) {
        return jsonResp({ ok: false, error: "Не указан friendship_id." }, 400);
      }

      const { data: row } = await admin
        .from("friendships")
        .select("id, requester_id, addressee_id")
        .eq("id", friendshipId)
        .maybeSingle();

      if (!row) {
        return jsonResp({ ok: false, error: "Запись дружбы не найдена." }, 404);
      }
      if (row.requester_id !== meId && row.addressee_id !== meId) {
        return jsonResp({ ok: false, error: "Нет прав на удаление." }, 403);
      }

      const { error: delErr } = await admin
        .from("friendships")
        .delete()
        .eq("id", friendshipId);
      if (delErr) {
        return jsonResp({ ok: false, error: delErr.message }, 400);
      }

      const lists = await fetchFriendLists(admin, meId);
      return jsonResp({ ok: true, message: "Удалено.", ...lists });
    }

    if (action === "set_lobby_status") {
      const status = String(body.status ?? "online").trim();
      if (!["online", "hosting", "playing", "offline"].includes(status)) {
        return jsonResp({ ok: false, error: "Недопустимый статус лобби." }, 400);
      }

      const roomName = String(body.room_name ?? "").trim().slice(0, 80);
      const roomCodeRaw = typeof body.room_code === "string" ? body.room_code.trim() : "";
      const roomCode = roomCodeRaw ? roomCodeRaw.slice(0, 1024) : null;
      const mcVersion = typeof body.mc_version === "string" ? body.mc_version.trim() : null;
      const engine = typeof body.engine === "string" ? body.engine.trim() : "Java";
      const loader = typeof body.loader === "string" ? body.loader.trim() : "Vanilla";
      const playersCount = Number(body.players_count ?? 1) || 1;
      const maxPlayers = Number(body.max_players ?? 20) || 20;

      const { data: prevLobby } = await admin
        .from("active_lobbies")
        .select("status, room_code, updated_at")
        .eq("user_id", meId)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      const { data: lobby, error: lobErr } = await admin
        .from("active_lobbies")
        .upsert(
          {
            user_id: meId,
            status,
            room_name: roomName,
            room_code: status === "hosting" ? roomCode : null,
            mc_version: mcVersion,
            engine,
            loader,
            players_count: playersCount,
            max_players: maxPlayers,
            started_at: prevLobby?.status === "hosting" && status === "hosting" ? undefined : nowIso,
            updated_at: nowIso,
          },
          { onConflict: "user_id" }
        )
        .select()
        .single();

      if (lobErr) {
        return jsonResp({ ok: false, error: lobErr.message }, 400);
      }

      // Broadcast host notification to all accepted friends when starting a new hosting session
      const shouldNotifyFriends =
        status === "hosting" &&
        Boolean(roomCode) &&
        (prevLobby?.status !== "hosting" || prevLobby?.room_code !== roomCode);

      if (shouldNotifyFriends && roomCode) {
        const [{ data: meProf }, { data: friendRows }] = await Promise.all([
          admin
            .from("launcher_profiles")
            .select("username")
            .eq("id", meId)
            .maybeSingle(),
          admin
            .from("friendships")
            .select("requester_id, addressee_id")
            .eq("status", "accepted")
            .or(`requester_id.eq.${meId},addressee_id.eq.${meId}`),
        ]);

        const senderName = meProf?.username ?? "Друг";
        const recipientIds = Array.from(
          new Set(
            (friendRows ?? []).map((r: { requester_id: string; addressee_id: string }) =>
              r.requester_id === meId ? r.addressee_id : r.requester_id
            )
          )
        );

        if (recipientIds.length > 0) {
          const verStr = mcVersion ? ` (${mcVersion})` : "";
          const nameStr = roomName ? `«${roomName}»` : "свой мир";
          const inserts = recipientIds.map((rid) => ({
            recipient_id: rid,
            sender_id: meId,
            sender_username: senderName,
            kind: "host_started",
            title: `${senderName} запустил(а) игру`,
            message: `Хостит ${nameStr}${verStr} — можно подключиться в 1 клик`,
            room_code: roomCode,
            mc_version: mcVersion,
            engine,
          }));
          await admin.from("friend_notifications").insert(inserts);
        }
      }

      return jsonResp({ ok: true, lobby });
    }

    if (action === "mark_notification_read") {
      const notifId = String(body.notification_id ?? "").trim();
      if (notifId) {
        await admin
          .from("friend_notifications")
          .update({ read: true })
          .eq("id", notifId)
          .eq("recipient_id", meId);
      } else {
        await admin
          .from("friend_notifications")
          .update({ read: true })
          .eq("recipient_id", meId);
      }
      return jsonResp({ ok: true });
    }

    return jsonResp({ ok: false, error: "Неизвестное действие." }, 400);
  } catch (err) {
    return jsonResp({ ok: false, error: String(err) }, 500);
  }
});
