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

      return jsonResp({
        ok: true,
        user_id: uid,
        username,
        mc_uuid: mcUuid,
        avatar_url: null,
        access_token: signed.session.access_token,
        refresh_token: signed.session.refresh_token,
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

      return jsonResp({
        ok: true,
        user_id: profRow.id,
        username: profRow.username,
        mc_uuid: profRow.mc_uuid,
        avatar_url: profRow.avatar_url,
        access_token: signed.session.access_token,
        refresh_token: signed.session.refresh_token,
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
      return jsonResp({
        ok: true,
        user_id: p.id,
        username: p.username,
        mc_uuid: p.mc_uuid,
        avatar_url: p.avatar_url,
        access_token: ref.session.access_token,
        refresh_token: ref.session.refresh_token,
      });
    }

    return jsonResp({ ok: false, error: "Неизвестное действие." }, 400);
  } catch (err) {
    return jsonResp({ ok: false, error: String(err) }, 500);
  }
});
