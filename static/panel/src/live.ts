// Live updates over Forge Realtime. The back end pings one global channel whenever alerts, sign-offs
// or gate blocks change (src/forge/writeback.ts). A ping carries no data, only an opaque issue hash,
// so every screen refetches through its own permission-checked resolver.
import { realtime } from '@forge/bridge';
import { useEffect, useRef } from 'react';

export const LIVE_CHANNEL = 'never-twice:changes';

type Ping = { issue?: string };
const parse = (p: unknown): Ping => {
  if (typeof p !== 'string') return (p ?? {}) as Ping;
  try {
    return JSON.parse(p) as Ping;
  } catch {
    return {};
  }
};

/**
 * Calls onChange (debounced) after pings. With `issue`, only pings about that work item count.
 * Realtime is an extra: if it can't subscribe, the screen still works and refreshes on reload.
 */
export function useLive(onChange: () => void, issue?: string, delayMs = 700) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    if (!realtime?.subscribeGlobal) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sub: { unsubscribe: () => Promise<void> } | undefined;
    let alive = true;
    realtime
      .subscribeGlobal(LIVE_CHANNEL, (payload) => {
        if (issue && parse(payload).issue !== issue) return;
        clearTimeout(timer);
        timer = setTimeout(() => cb.current(), delayMs);
      })
      .then((s) => (alive ? (sub = s) : void s.unsubscribe().catch(() => {})))
      .catch(() => {});
    return () => {
      alive = false;
      clearTimeout(timer);
      sub?.unsubscribe().catch(() => {});
    };
  }, [issue, delayMs]);
}
