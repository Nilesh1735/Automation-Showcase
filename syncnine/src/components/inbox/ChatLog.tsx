"use client";

import { useEffect, useRef } from "react";
import { markReadAction } from "@/app/actions/inbox";

export type LogMessage = {
  id: string;
  who: string;
  side: "customer" | "team" | "auto";
  body: string;
  at: string;
  time: string;
  note: string;
  failed: string;
  status: string;
  media: { href: string; kind: "image" | "video" | "audio" | "file"; name: string } | null;
};

const statusNames: Record<string, string> = { queued: "Sending", sent: "Sent", delivered: "Delivered", read: "Read" };

/** A chat's messages, newest at the bottom and kept in view. Opening the chat marks it read. */
export function ChatLog({
  conversationId,
  unread,
  name,
  messages
}: {
  conversationId: string;
  unread: number;
  name: string;
  messages: LogMessage[];
}) {
  const log = useRef<HTMLOListElement>(null);
  const count = messages.length;
  const last = messages.at(-1)?.id ?? "";

  useEffect(() => {
    if (unread > 0) void markReadAction(conversationId);
  }, [conversationId, unread]);

  useEffect(() => {
    if (log.current && count >= 0 && last !== null) log.current.scrollTop = log.current.scrollHeight;
  }, [count, last]);

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the log scrolls, so keyboard users need to reach it (WCAG 2.1.1).
    <ol className="anc-chat-log" ref={log} aria-label={`Messages with ${name}`} aria-live="polite" tabIndex={0}>
      {messages.length === 0 && <li className="anc-field-help">No messages yet.</li>}
      {messages.map((message) => (
        <li
          key={message.id}
          className={`anc-msg ${message.side === "customer" ? "is-assistant" : message.side === "team" ? "is-visitor" : "is-auto"}${message.failed ? " is-failed" : ""}`}
        >
          <span className="anc-msg-who">
            {message.who}
            <span className="visually-hidden">:</span>
          </span>
          {message.media?.kind === "image" && (
            <a href={message.media.href} target="_blank" rel="noreferrer">
              {/* biome-ignore lint/performance/noImgElement: a private file behind a short-lived link. */}
              <img
                className="anc-msg-media"
                src={message.media.href}
                alt={message.media.name || "Photo"}
                loading="lazy"
              />
            </a>
          )}
          {message.media?.kind === "video" && (
            // biome-ignore lint/a11y/useMediaCaption: customers' own videos come without captions.
            <video className="anc-msg-media" src={message.media.href} controls preload="metadata" />
          )}
          {message.media?.kind === "audio" && (
            // biome-ignore lint/a11y/useMediaCaption: customers' voice notes come without captions.
            <audio src={message.media.href} controls preload="metadata" />
          )}
          {message.media?.kind === "file" && (
            <a className="anc-inline-link" href={message.media.href} target="_blank" rel="noreferrer">
              Open {message.media.name || "the file"}
            </a>
          )}
          {message.body && <span>{message.body}</span>}
          <span className="anc-msg-meta">
            <time dateTime={message.at}>{message.time}</time>
            {message.note && <span>{message.note}</span>}
            {message.side !== "customer" && !message.failed && statusNames[message.status] && (
              <span>{statusNames[message.status]}</span>
            )}
          </span>
          {message.failed && <span className="anc-msg-meta">Not sent: {message.failed}</span>}
        </li>
      ))}
    </ol>
  );
}
