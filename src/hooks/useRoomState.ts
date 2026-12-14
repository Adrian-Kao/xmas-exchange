import { useEffect, useRef, useState } from 'react';
import { roomService } from '../services/room.service';
import { BackendError, normalizeError } from '../services/api';
import type { ProjectorState } from '../types/room.types';

function useRoomFeed<T extends Pick<ProjectorState, 'room'>>(roomId: string, read: (id: string) => Promise<T>) {
  const [state, setState] = useState<T | null>(null);
  const [error, setError] = useState<BackendError | null>(null);
  const [live, setLive] = useState(false);
  const loader = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let active = true, subscribed = false, pending = false, denied = false;
    let stop: (() => void) | undefined;
    let loading: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      if (active && !denied && !document.hidden && navigator.onLine) {
        // Backstop for lost notifications and for networks blocking WebSockets.
        timer = setTimeout(() => void refresh(), subscribed ? 25_000 : 2000);
      }
    };
    const status = (connected: boolean) => {
      subscribed = connected;
      setLive(connected && navigator.onLine);
      schedule();
    };
    async function load() {
      try {
        const next = await read(roomId);
        if (!active) return;
        setState(current => current?.room.id === next.room.id && current.room.revision > next.room.revision ? current : next);
        setError(null);
        setLive(subscribed && navigator.onLine);
        // Never create an Auth user for the homepage, demo or a rejected room.
        if (!stop) {
          stop = () => {};
          void import('../lib/realtime').then(({ listen }) => {
            if (active && !denied) stop = listen(roomId, () => { if (!document.hidden) void refresh(); }, status);
          }).catch(() => { if (active) { stop = undefined; status(false); } });
        }
      } catch (e) {
        if (!active) return;
        const failure = normalizeError(e);
        setError(failure);
        setLive(false);
        if (['AUTH_EXPIRED', 'AUTH_REQUIRED', 'ROOM_NOT_FOUND_OR_FORBIDDEN'].includes(failure.code)) {
          denied = true;
          pending = false;
          setState(null);
          stop?.();
          stop = undefined;
          subscribed = false;
        }
      }
    }
    // Never let a slow response overwrite a newer private draft with the same
    // public revision. A burst during an in-flight read schedules one more read.
    function refresh(): Promise<void> {
      if (!active) return Promise.resolve();
      denied = false;
      clearTimeout(timer);
      if (loading) { pending = true; return loading; }
      loading = (async () => {
        do { pending = false; await load(); } while (pending && active);
        loading = undefined;
        schedule();
      })();
      return loading;
    }
    loader.current = refresh;
    void refresh();
    const wake = () => {
      clearTimeout(timer);
      if (!navigator.onLine) setLive(false);
      else if (!document.hidden && !denied) void refresh();
    };
    window.addEventListener('offline', wake);
    window.addEventListener('online', wake);
    window.addEventListener('pageshow', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      active = false;
      stop?.();
      clearTimeout(timer);
      window.removeEventListener('offline', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('pageshow', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [roomId, read]);
  return { state, error, live, refresh: () => loader.current() };
}

export const useRoomState = (id: string) => useRoomFeed(id, roomService.get);
export const useProjectorState = (id: string) => useRoomFeed(id, roomService.projector);
