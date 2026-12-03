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

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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
  if (peerIds.length > 0) {
    const { data: profs, error: profErr } = await admin
      .from("launcher_profiles")
      .select("id, username, mc_uuid, avatar_url")
      .in("id", peerIds);
    if (profErr) {
      throw new Error(`Ошибка чтения профилей друзей: ${profErr.message}`);
    }
    for (const p of (profs ?? []) as ProfileRow[]) {
      profileMap.set(p.id, p);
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

    const dto = {
      friendship_id: r.id,
      user_id: prof.id,
      username: prof.username,
      mc_uuid: prof.mc_uuid,
      avatar_url: prof.avatar_url,
      note: r.note || "",
      room_code: r.room_code,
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
    return jsonResp({ ok: false, error: "Войдите в аккаунт Skyline Cloud." }, 401);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResp(
      { ok: false, error: "Сессия истекла, войдите в Skyline Cloud снова." },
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
      const { data: target } = await admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .ilike("username", targetName)
        .maybeSingle();

      if (!target) {
        return jsonResp({
          ok: true,
          exists: false,
          profile: null,
        });
      }
      return jsonResp({
        ok: true,
        exists: true,
        profile: target,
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

      const { data: target } = await admin
        .from("launcher_profiles")
        .select("id, username")
        .ilike("username", targetName)
        .maybeSingle();

      if (!target) {
        return jsonResp(
          {
            ok: false,
            error: `Игрок «${targetName}» не найден в базе данных Skyline Cloud. Он должен сначала зарегистрироваться.`,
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
        .select("id, addressee_id, status")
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

    return jsonResp({ ok: false, error: "Неизвестное действие." }, 400);
  } catch (err) {
    return jsonResp({ ok: false, error: String(err) }, 500);
  }
});
