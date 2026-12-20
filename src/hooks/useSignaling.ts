import { useCallback, useEffect, useRef, useState } from 'react';
import { IncomingInvite, OnlineDevice, UserProfile } from '../types';

export type SignalingStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export type SignalingMessage = Record<string, unknown> & { type: string };

type MessageListener = (msg: SignalingMessage) => void;

export function useSignaling(profile: UserProfile, onInvite?: (invite: IncomingInvite) => void) {
  const [status, setStatus] = useState<SignalingStatus>('connecting');
  const [onlineDevices, setOnlineDevices] = useState<OnlineDevice[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<MessageListener>>(new Set());
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const profileRef = useRef(profile);
  const inviteCbRef = useRef(onInvite);
  const unmountedRef = useRef(false);

  profileRef.current = profile;
  inviteCbRef.current = onInvite;

  const send = useCallback((payload: SignalingMessage): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const subscribe = useCallback((listener: MessageListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const connect = useCallback(() => {
    if (unmountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    setStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        setStatus('connected');
        const p = profileRef.current;
        ws.send(
          JSON.stringify({
            type: 'register',
            deviceId: p.deviceId,
            displayName: p.displayName,
            deviceKind: p.deviceKind,
            accentColor: p.accentColor,
            osLabel: p.osLabel,
          }),
        );
      };

      ws.onmessage = (event) => {
        let data: SignalingMessage;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (data.type === 'devices:update' && Array.isArray(data.devices)) {
          setOnlineDevices(data.devices as OnlineDevice[]);
        } else if (data.type === 'device:invite' && inviteCbRef.current) {
          inviteCbRef.current(data as unknown as IncomingInvite);
        }
        listenersRef.current.forEach((fn) => fn(data));
      };

      ws.onerror = () => {
        ws.close();
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (unmountedRef.current) return;
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(12_000, 1000 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    } catch {
      setStatus('offline');
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    connect();

    const handleOnline = () => {
      reconnectAttemptRef.current = 0;
      connect();
    };
    const handleOffline = () => setStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const pingInterval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20_000);

    return () => {
      unmountedRef.current = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [connect]);

  // Broadcast live profile updates whenever displayName/deviceKind/accent changes
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'profile:update',
          deviceId: profile.deviceId,
          displayName: profile.displayName,
          deviceKind: profile.deviceKind,
          accentColor: profile.accentColor,
          osLabel: profile.osLabel,
        }),
      );
    }
  }, [profile.deviceId, profile.displayName, profile.deviceKind, profile.accentColor, profile.osLabel]);

  return {
    status,
    onlineDevices,
    send,
    subscribe,
    reconnect: connect,
  };
}
