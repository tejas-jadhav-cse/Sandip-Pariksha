'use client';

import {type Socket, io} from 'socket.io-client';
import {LIVE_NAMESPACE} from './protocol';

/**
 * The browser's end of the live-exam socket (spec §15).
 *
 * The URL comes from the server as a prop rather than from a NEXT_PUBLIC
 * variable, because the two deployments differ: behind Caddy the realtime
 * server is the same origin under `/rt`, and in development it is a separate
 * process on another port. A prop keeps that a deployment detail instead of
 * baking it into the client bundle.
 *
 * `withCredentials` is the whole authentication story: the session cookie
 * rides along and the server validates it exactly as the web app does.
 */
export function connectLive(url: string): Socket {
  return io(`${socketOrigin(url)}${LIVE_NAMESPACE}`, {
    path: '/rt/socket.io',
    withCredentials: true,
    // Websocket first: an exam hall is the wrong place to discover that
    // long-polling works and costs four times the requests.
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
}

/**
 * Where the socket actually connects.
 *
 * The configured URL gives the protocol and the port; the HOSTNAME always
 * comes from the page. That matters more than it looks in development, where
 * `localhost` and `127.0.0.1` are different hosts to a browser: a socket
 * opened on the other one gets no session cookie and is refused by CORS, and
 * the lobby sits there saying "connection lost" with nothing in any log.
 *
 * Behind Caddy both are the same origin anyway, so this changes nothing in
 * production.
 */
export function socketOrigin(url: string): string {
  const configured = new URL(url.replace(/^ws/, 'http').replace(/\/rt\/?$/, ''));
  if (typeof window !== 'undefined') configured.hostname = window.location.hostname;
  return configured.origin;
}

/**
 * Promisified emit, for the request/response events the protocol uses.
 *
 * Ten seconds unless the caller says otherwise: starting a full hall creates
 * three hundred papers before it answers, so the control room gives Start
 * and End longer.
 */
export function ask<T>(
  socket: Socket,
  event: string,
  payload: unknown,
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result: T) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    socket.emit(event, payload, done);
    // A server that never acknowledges must not leave a student's screen
    // waiting for ever with no way to try again.
    setTimeout(() => done({ok: false, reason: 'timeout'} as T), timeoutMs);
  });
}
