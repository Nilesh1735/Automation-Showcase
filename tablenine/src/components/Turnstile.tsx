"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Cloudflare Turnstile, when the server passes a site key (src/lib/turnstile.ts). The widget shows only when Cloudflare
 * wants the visitor to tick it; otherwise it works unseen. Each token is used once, so callers reset after each use.
 */

export type TurnstileConfig = { siteKey: string; nonce: string } | null;

type TurnstileApi = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const scriptUrl = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const tokenWaitMs = 15_000;
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(nonce: string) {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;
    if (nonce) script.nonce = nonce;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile didn't load")));
    script.onerror = () => {
      loading = null;
      reject(new Error("Turnstile didn't load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export function useTurnstile(config: TurnstileConfig, action: "diner" | "sign_in") {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const token = useRef("");
  const waiting = useRef<((value: string) => void)[]>([]);
  const siteKey = config?.siteKey;
  const nonce = config?.nonce ?? "";

  useEffect(() => {
    if (!siteKey) return;
    let gone = false;
    const settle = (value: string) => {
      token.current = value;
      for (const resolve of waiting.current.splice(0)) resolve(value);
    };
    loadTurnstile(nonce)
      .then((api) => {
        if (gone || !box.current) return;
        widget.current = api.render(box.current, {
          sitekey: siteKey,
          action,
          appearance: "interaction-only",
          "response-field": false,
          callback: (value: string) => settle(value),
          "expired-callback": () => {
            token.current = "";
          },
          "error-callback": () => {
            token.current = "";
          }
        });
      })
      .catch(() => settle(""));
    return () => {
      gone = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
      token.current = "";
    };
  }, [siteKey, nonce, action]);

  /** The current token, waiting up to 15 s for one; undefined when Turnstile is off. */
  const getToken = useCallback(async (): Promise<string | undefined> => {
    if (!siteKey) return undefined;
    if (token.current) return token.current;
    return new Promise<string>((resolve) => {
      waiting.current.push(resolve);
      window.setTimeout(() => resolve(token.current), tokenWaitMs);
    });
  }, [siteKey]);

  /** Asks for a fresh token after one was sent. */
  const reset = useCallback(() => {
    token.current = "";
    if (widget.current) window.turnstile?.reset(widget.current);
  }, []);

  return { box, getToken, reset, enabled: Boolean(siteKey) };
}
