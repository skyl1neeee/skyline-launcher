import { useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { api } from "../api";
import type { FriendNotificationItem } from "../types";

interface UseCloudRealtimeOptions {
  enabled: boolean;
  isHosting: boolean;
  hostingInfo?: {
    roomName: string;
    roomCode: string | null;
    mcVersion: string | null;
    engine: string | null;
    loader: string | null;
  };
  onRefreshFriends: () => void | Promise<void>;
  onNotification: (notif: FriendNotificationItem) => void;
}

/**
 * Maintains a live Supabase Realtime WebSocket subscription for:
 * - Instant host status changes in `public.active_lobbies`
 * - Instant friend request updates in `public.friendships`
 * - Real-time push notifications in `public.friend_notifications`
 * Also sends periodic presence heartbeats while connected.
 */
export function useCloudRealtime({
  enabled,
  isHosting,
  hostingInfo,
  onRefreshFriends,
  onNotification,
}: UseCloudRealtimeOptions) {
  const refreshRef = useRef(onRefreshFriends);
  const notifRef = useRef(onNotification);
  refreshRef.current = onRefreshFriends;
  notifRef.current = onNotification;

  const isHostingRef = useRef(isHosting);
  const hostingInfoRef = useRef(hostingInfo);
  isHostingRef.current = isHosting;
  hostingInfoRef.current = hostingInfo;

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let client: ReturnType<typeof createClient> | null = null;
    let debounceTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    const seenNotifIds = new Set<string>();

    const scheduleRefresh = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        refreshRef.current();
      }, 240);
    };

    const sendHeartbeat = () => {
      if (isHostingRef.current && hostingInfoRef.current?.roomCode) {
        api
          .cloudSetLobbyStatus({
            status: "hosting",
            room_name: hostingInfoRef.current.roomName,
            room_code: hostingInfoRef.current.roomCode,
            mc_version: hostingInfoRef.current.mcVersion,
            engine: hostingInfoRef.current.engine,
            loader: hostingInfoRef.current.loader,
          })
          .catch(() => {});
      } else {
        api.cloudSetLobbyStatus({ status: "online" }).catch(() => {});
      }
    };

    (async () => {
      const session = await api.cloudGetRealtimeSession().catch(() => null);
      if (cancelled || !session) return;

      client = createClient(session.supabase_url, session.publishable_key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        },
      });
      client.realtime.setAuth(session.access_token);

      channel = client
        .channel(`skyline-social-${session.user_id}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "active_lobbies" },
          () => {
            scheduleRefresh();
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "friendships" },
          () => {
            scheduleRefresh();
          }
        )
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "friend_notifications",
            filter: `recipient_id=eq.${session.user_id}`,
          },
          (payload) => {
            const row = payload.new as FriendNotificationItem | undefined;
            if (!row || !row.id || seenNotifIds.has(row.id)) return;
            seenNotifIds.add(row.id);
            notifRef.current(row);
            scheduleRefresh();
          }
        )
        .subscribe();

      // Fetch recent unread notifications once right after connecting
      const { data: unread } = await client
        .from("friend_notifications")
        .select("*")
        .eq("recipient_id", session.user_id)
        .eq("read", false)
        .order("created_at", { ascending: false })
        .limit(5);

      if (!cancelled && Array.isArray(unread) && unread.length > 0) {
        const newest = unread[0] as FriendNotificationItem;
        if (
          newest.kind === "host_started" &&
          Date.now() - Date.parse(newest.created_at) < 5 * 60 * 1000 &&
          !seenNotifIds.has(newest.id)
        ) {
          seenNotifIds.add(newest.id);
          notifRef.current(newest);
        }
      }

      sendHeartbeat();
      heartbeatTimer = window.setInterval(sendHeartbeat, 75_000);
    })();

    return () => {
      cancelled = true;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      if (heartbeatTimer) window.clearInterval(heartbeatTimer);
      if (channel && client) {
        client.removeChannel(channel);
      }
      if (!isHostingRef.current) {
        api.cloudSetLobbyStatus({ status: "offline" }).catch(() => {});
      }
    };
  }, [enabled]);
}
