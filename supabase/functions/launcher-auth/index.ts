import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function fetchLinkedAccounts(
  admin: ReturnType<typeof createClient>,
  userId: string
) {
  const { data } = await admin
    .from("linked_accounts")
    .select("id, provider, provider_account_id, provider_username, created_at, updated_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  return data ?? [];
}

async function mintPasswordlessSession(
  admin: ReturnType<typeof createClient>,
  pubClient: ReturnType<typeof createClient>,
  userId: string
): Promise<{ access_token: string; refresh_token: string }> {
  const { data: userRes, error: uErr } = await admin.auth.admin.getUserById(userId);
  if (uErr || !userRes?.user?.email) {
    throw new Error("Не удалось получить e-mail пользователя для создания сессии.");
  }
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: userRes.user.email,
  });
  const tokenHash = linkData?.properties?.hashed_token;
  if (linkErr || !tokenHash) {
    throw new Error(linkErr?.message || "Не удалось сгенерировать токен входа.");
  }
  const { data: verified, error: verErr } = await pubClient.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });
  if (verErr || !verified?.session) {
    throw new Error(verErr?.message || "Не удалось открыть сессию пользователя.");
  }
  return {
    access_token: verified.session.access_token,
    refresh_token: verified.session.refresh_token,
  };
}

async function suggestUniqueTag(
  admin: ReturnType<typeof createClient>,
  rawName: string
): Promise<string> {
  let base = rawName
    .replace(/[^A-Za-z0-9_]/g, "")
    .slice(0, 12);
  if (base.length < 3) {
    base = `Player_${Math.floor(100 + Math.random() * 899)}`.slice(0, 12);
  }
  for (let i = 0; i < 6; i++) {
    const candidate =
      i === 0 ? base : `${base.slice(0, 12)}${Math.floor(10 + Math.random() * 89)}`;
    const { data: taken } = await admin
      .from("launcher_profiles")
      .select("id")
      .ilike("username", candidate)
      .maybeSingle();
    if (!taken) return candidate;
  }
  return `${base.slice(0, 10)}${Math.floor(1000 + Math.random() * 8999)}`;
}

async function getBearerUserId(
  req: Request,
  admin: ReturnType<typeof createClient>
): Promise<string | null> {
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user.id;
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
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? serviceKey;
  if (!supabaseUrl || !serviceKey) {
    return jsonResp({ ok: false, error: "Supabase runtime env is missing" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const pubClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const body = await req.json();
    const action = String(body.action ?? "").trim();

    if (action === "register") {
      const username = String(body.username ?? "").trim();
      const password = String(body.password ?? "");
      const emailRaw = typeof body.email === "string" ? body.email.trim() : "";
      const mcUuid =
        typeof body.mc_uuid === "string" && /^[a-f0-9]{32}$/.test(body.mc_uuid)
          ? body.mc_uuid
          : crypto.randomUUID().replaceAll("-", "");

      if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
        return jsonResp(
          {
            ok: false,
            error: "Логин должен быть 3–16 символов (латиница, цифры, '_').",
          },
          400
        );
      }
      if (password.length < 6) {
        return jsonResp(
          { ok: false, error: "Пароль должен содержать минимум 6 символов." },
          400
        );
      }

      const { data: existing } = await admin
        .from("launcher_profiles")
        .select("id")
        .ilike("username", username)
        .maybeSingle();

      if (existing) {
        return jsonResp(
          { ok: false, error: `Логин «${username}» уже занят.` },
          409
        );
      }

      const authEmail =
        emailRaw && emailRaw.includes("@")
          ? emailRaw.toLowerCase()
          : `${username.toLowerCase()}@skyline.local`;

      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: { username },
      });

      if (createErr || !created.user) {
        return jsonResp(
          {
            ok: false,
            error: createErr?.message || "Не удалось создать учётную запись.",
          },
          400
        );
      }

      const uid = created.user.id;
      const { error: profErr } = await admin.from("launcher_profiles").insert({
        id: uid,
        username,
        mc_uuid: mcUuid,
        avatar_url: null,
      });

      if (profErr) {
        await admin.auth.admin.deleteUser(uid);
        return jsonResp(
          { ok: false, error: `Ошибка сохранения профиля: ${profErr.message}` },
          400
        );
      }

      await admin.from("linked_accounts").upsert(
        {
          user_id: uid,
          provider: "skyline",
          provider_account_id: uid,
          provider_username: username,
        },
        { onConflict: "provider,provider_account_id" }
      );

      const { data: signed, error: signErr } =
        await pubClient.auth.signInWithPassword({
          email: authEmail,
          password,
        });

      if (signErr || !signed.session) {
        return jsonResp(
          { ok: false, error: signErr?.message || "Не удалось открыть сессию." },
          400
        );
      }

      const linked_accounts = await fetchLinkedAccounts(admin, uid);
      return jsonResp({
        ok: true,
        needs_nickname: false,
        user_id: uid,
        username,
        mc_uuid: mcUuid,
        avatar_url: null,
        access_token: signed.session.access_token,
        refresh_token: signed.session.refresh_token,
        linked_accounts,
      });
    }

    if (action === "login") {
      const login = String(body.login ?? "").trim();
      const password = String(body.password ?? "");
      if (!login || !password) {
        return jsonResp({ ok: false, error: "Введите логин и пароль." }, 400);
      }

      let emailToUse = "";
      let profRow: {
        id: string;
        username: string;
        mc_uuid: string;
        avatar_url: string | null;
      } | null = null;

      if (login.includes("@")) {
        emailToUse = login.toLowerCase();
      } else {
        const { data: p } = await admin
          .from("launcher_profiles")
          .select("id, username, mc_uuid, avatar_url")
          .ilike("username", login)
          .maybeSingle();
        if (!p) {
          return jsonResp({ ok: false, error: "Неверный логин или пароль." }, 401);
        }
        profRow = p;
        const { data: u } = await admin.auth.admin.getUserById(p.id);
        emailToUse = u?.user?.email ?? `${p.username.toLowerCase()}@skyline.local`;
      }

      const { data: signed, error: signErr } =
        await pubClient.auth.signInWithPassword({
          email: emailToUse,
          password,
        });

      if (signErr || !signed.session || !signed.user) {
        return jsonResp({ ok: false, error: "Неверный логин или пароль." }, 401);
      }

      if (!profRow) {
        const { data: p } = await admin
          .from("launcher_profiles")
          .select("id, username, mc_uuid, avatar_url")
          .eq("id", signed.user.id)
          .maybeSingle();
        profRow = p;
      }

      if (!profRow) {
        return jsonResp({ ok: false, error: "Профиль игрока не найден." }, 404);
      }

      await admin.from("linked_accounts").upsert(
        {
          user_id: profRow.id,
          provider: "skyline",
          provider_account_id: profRow.id,
          provider_username: profRow.username,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "provider,provider_account_id" }
      );

      const linked_accounts = await fetchLinkedAccounts(admin, profRow.id);
      return jsonResp({
        ok: true,
        needs_nickname: false,
        user_id: profRow.id,
        username: profRow.username,
        mc_uuid: profRow.mc_uuid,
        avatar_url: profRow.avatar_url,
        access_token: signed.session.access_token,
        refresh_token: signed.session.refresh_token,
        linked_accounts,
      });
    }

    if (action === "refresh") {
      const refresh_token = String(body.refresh_token ?? "").trim();
      if (!refresh_token) {
        return jsonResp({ ok: false, error: "Отсутствует refresh_token." }, 400);
      }
      const { data: ref, error: refErr } = await pubClient.auth.refreshSession({
        refresh_token,
      });
      if (refErr || !ref.session || !ref.user) {
        return jsonResp({ ok: false, error: "Сессия истекла, войдите снова." }, 401);
      }
      const { data: p } = await admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .eq("id", ref.user.id)
        .maybeSingle();
      if (!p) {
        return jsonResp({ ok: false, error: "Профиль не найден." }, 404);
      }
      const linked_accounts = await fetchLinkedAccounts(admin, p.id);
      return jsonResp({
        ok: true,
        needs_nickname: false,
        user_id: p.id,
        username: p.username,
        mc_uuid: p.mc_uuid,
        avatar_url: p.avatar_url,
        access_token: ref.session.access_token,
        refresh_token: ref.session.refresh_token,
        linked_accounts,
      });
    }

    if (action === "oauth_resolve") {
      const provider = String(body.provider ?? "").trim().toLowerCase();
      const providerAccountId = String(body.provider_account_id ?? "").trim();
      const providerUsername = String(body.provider_username ?? "").trim() || "Player";
      if (!["elyby", "microsoft", "offline", "skyline"].includes(provider)) {
        return jsonResp({ ok: false, error: "Неподдерживаемый провайдер." }, 400);
      }
      if (!providerAccountId) {
        return jsonResp({ ok: false, error: "Отсутствует provider_account_id." }, 400);
      }

      const { data: linkRow } = await admin
        .from("linked_accounts")
        .select("id, user_id")
        .eq("provider", provider)
        .eq("provider_account_id", providerAccountId)
        .maybeSingle();

      if (!linkRow) {
        const suggested_username = await suggestUniqueTag(admin, providerUsername);
        return jsonResp({
          ok: true,
          needs_nickname: true,
          suggested_username,
        });
      }

      const { data: p } = await admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .eq("id", linkRow.user_id)
        .maybeSingle();

      if (!p) {
        const suggested_username = await suggestUniqueTag(admin, providerUsername);
        return jsonResp({
          ok: true,
          needs_nickname: true,
          suggested_username,
        });
      }

      await admin
        .from("linked_accounts")
        .update({
          provider_username: providerUsername,
          updated_at: new Date().toISOString(),
        })
        .eq("id", linkRow.id);

      const sess = await mintPasswordlessSession(admin, pubClient, p.id);
      const linked_accounts = await fetchLinkedAccounts(admin, p.id);

      return jsonResp({
        ok: true,
        needs_nickname: false,
        user_id: p.id,
        username: p.username,
        mc_uuid: p.mc_uuid,
        avatar_url: p.avatar_url,
        access_token: sess.access_token,
        refresh_token: sess.refresh_token,
        linked_accounts,
      });
    }

    if (action === "oauth_complete") {
      const provider = String(body.provider ?? "").trim().toLowerCase();
      const providerAccountId = String(body.provider_account_id ?? "").trim();
      const providerUsername = String(body.provider_username ?? "").trim() || "Player";
      const username = String(body.username ?? "").trim();
      const mcUuid =
        typeof body.mc_uuid === "string" && /^[a-f0-9]{32}$/.test(body.mc_uuid)
          ? body.mc_uuid
          : crypto.randomUUID().replaceAll("-", "");
      const avatarUrl =
        typeof body.avatar_url === "string" && body.avatar_url.trim().length > 0
          ? body.avatar_url.trim()
          : null;

      if (!["elyby", "microsoft", "offline", "skyline"].includes(provider)) {
        return jsonResp({ ok: false, error: "Неподдерживаемый провайдер." }, 400);
      }
      if (!providerAccountId) {
        return jsonResp({ ok: false, error: "Отсутствует provider_account_id." }, 400);
      }

      // If already linked, mint and return directly
      const { data: alreadyLinked } = await admin
        .from("linked_accounts")
        .select("user_id")
        .eq("provider", provider)
        .eq("provider_account_id", providerAccountId)
        .maybeSingle();

      if (alreadyLinked?.user_id) {
        const { data: existingProf } = await admin
          .from("launcher_profiles")
          .select("id, username, mc_uuid, avatar_url")
          .eq("id", alreadyLinked.user_id)
          .maybeSingle();
        if (existingProf) {
          const sess = await mintPasswordlessSession(admin, pubClient, existingProf.id);
          const linked_accounts = await fetchLinkedAccounts(admin, existingProf.id);
          return jsonResp({
            ok: true,
            needs_nickname: false,
            user_id: existingProf.id,
            username: existingProf.username,
            mc_uuid: existingProf.mc_uuid,
            avatar_url: existingProf.avatar_url,
            access_token: sess.access_token,
            refresh_token: sess.refresh_token,
            linked_accounts,
          });
        }
      }

      if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
        return jsonResp(
          {
            ok: false,
            error: "Никнейм (тег) должен быть 3–16 символов (латиница, цифры, '_').",
          },
          400
        );
      }

      const { data: tagTaken } = await admin
        .from("launcher_profiles")
        .select("id")
        .ilike("username", username)
        .maybeSingle();

      if (tagTaken) {
        return jsonResp(
          { ok: false, error: `Тег «${username}» уже занят. Выберите другой.` },
          409
        );
      }

      const synthEmail = `${provider}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}@oauth.skyline.local`;
      const synthPassword = crypto.randomUUID() + crypto.randomUUID();
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email: synthEmail,
        password: synthPassword,
        email_confirm: true,
        user_metadata: { username, oauth_provider: provider },
      });

      if (createErr || !created.user) {
        return jsonResp(
          {
            ok: false,
            error: createErr?.message || "Не удалось создать облачный профиль.",
          },
          400
        );
      }

      const uid = created.user.id;
      const { error: profErr } = await admin.from("launcher_profiles").insert({
        id: uid,
        username,
        mc_uuid: mcUuid,
        avatar_url: avatarUrl,
      });

      if (profErr) {
        await admin.auth.admin.deleteUser(uid);
        return jsonResp(
          { ok: false, error: `Ошибка создания профиля: ${profErr.message}` },
          400
        );
      }

      const { error: linkErr } = await admin.from("linked_accounts").insert({
        user_id: uid,
        provider,
        provider_account_id: providerAccountId,
        provider_username: providerUsername,
      });

      if (linkErr) {
        await admin.auth.admin.deleteUser(uid);
        return jsonResp(
          { ok: false, error: `Ошибка привязки аккаунта: ${linkErr.message}` },
          400
        );
      }

      const sess = await mintPasswordlessSession(admin, pubClient, uid);
      const linked_accounts = await fetchLinkedAccounts(admin, uid);

      return jsonResp({
        ok: true,
        needs_nickname: false,
        user_id: uid,
        username,
        mc_uuid: mcUuid,
        avatar_url: avatarUrl,
        access_token: sess.access_token,
        refresh_token: sess.refresh_token,
        linked_accounts,
      });
    }

    if (action === "list_linked") {
      const meId = await getBearerUserId(req, admin);
      if (!meId) {
        return jsonResp({ ok: false, error: "Требуется авторизация в БД." }, 401);
      }
      const { data: p } = await admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .eq("id", meId)
        .maybeSingle();
      const linked_accounts = await fetchLinkedAccounts(admin, meId);
      return jsonResp({
        ok: true,
        user_id: meId,
        username: p?.username ?? null,
        mc_uuid: p?.mc_uuid ?? null,
        avatar_url: p?.avatar_url ?? null,
        linked_accounts,
      });
    }

    if (action === "link_provider") {
      const meId = await getBearerUserId(req, admin);
      if (!meId) {
        return jsonResp({ ok: false, error: "Требуется авторизация в БД." }, 401);
      }
      const provider = String(body.provider ?? "").trim().toLowerCase();
      const providerAccountId = String(body.provider_account_id ?? "").trim();
      const providerUsername = String(body.provider_username ?? "").trim() || "Player";
      if (!["elyby", "microsoft", "offline", "skyline"].includes(provider)) {
        return jsonResp({ ok: false, error: "Неподдерживаемый провайдер." }, 400);
      }
      if (!providerAccountId) {
        return jsonResp({ ok: false, error: "Отсутствует provider_account_id." }, 400);
      }

      const { data: existing } = await admin
        .from("linked_accounts")
        .select("id, user_id")
        .eq("provider", provider)
        .eq("provider_account_id", providerAccountId)
        .maybeSingle();

      if (existing && existing.user_id !== meId) {
        return jsonResp(
          {
            ok: false,
            error: "Этот провайдер уже привязан к другому профилю в базе данных.",
          },
          409
        );
      }

      const { error: upsertErr } = await admin.from("linked_accounts").upsert(
        {
          user_id: meId,
          provider,
          provider_account_id: providerAccountId,
          provider_username: providerUsername,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "provider,provider_account_id" }
      );

      if (upsertErr) {
        return jsonResp({ ok: false, error: upsertErr.message }, 400);
      }

      const { data: p } = await admin
        .from("launcher_profiles")
        .select("id, username, mc_uuid, avatar_url")
        .eq("id", meId)
        .maybeSingle();
      const linked_accounts = await fetchLinkedAccounts(admin, meId);
      return jsonResp({
        ok: true,
        user_id: meId,
        username: p?.username ?? null,
        mc_uuid: p?.mc_uuid ?? null,
        avatar_url: p?.avatar_url ?? null,
        linked_accounts,
      });
    }

    if (action === "unlink_provider") {
      const meId = await getBearerUserId(req, admin);
      if (!meId) {
        return jsonResp({ ok: false, error: "Требуется авторизация в БД." }, 401);
      }
      const provider = String(body.provider ?? "").trim().toLowerCase();
      const providerAccountId = String(body.provider_account_id ?? "").trim();

      const current = await fetchLinkedAccounts(admin, meId);
      if (current.length <= 1) {
        return jsonResp(
          {
            ok: false,
            error: "Нельзя отвязать последний способ входа от профиля.",
          },
          400
        );
      }

      const { error: delErr } = await admin
        .from("linked_accounts")
        .delete()
        .eq("user_id", meId)
        .eq("provider", provider)
        .eq("provider_account_id", providerAccountId);

      if (delErr) {
        return jsonResp({ ok: false, error: delErr.message }, 400);
      }

      const linked_accounts = await fetchLinkedAccounts(admin, meId);
      return jsonResp({ ok: true, user_id: meId, linked_accounts });
    }

    return jsonResp({ ok: false, error: "Неизвестное действие." }, 400);
  } catch (err) {
    return jsonResp({ ok: false, error: String(err) }, 500);
  }
});
