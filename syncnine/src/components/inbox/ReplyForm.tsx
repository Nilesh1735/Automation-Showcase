"use client";

import { Send } from "lucide-react";
import { type FormEvent, type ReactNode, useRef, useState, useTransition } from "react";
import { replyAction } from "@/app/actions/inbox";
import { useReplies } from "@/components/inbox/InstantReplies";
import { answered, keepFields } from "@/lib/answered";
import type { FormState } from "@/lib/forms";

const send = answered(replyAction, "No answer came back. Look in the chat before you send it again.");

/**
 * The reply box. A text reply shows in the chat at once and leaves the box free, so the next one can follow straight
 * away; they go out in order. One that wasn't sent comes back to the box with the reason. A file stays in the form
 * until it has gone, and only one goes at a time.
 */
export function ReplyForm({
  conversationId,
  id,
  name,
  max,
  disabled,
  children
}: {
  conversationId: string;
  id: string;
  name: string;
  max: number;
  disabled: boolean;
  children?: ReactNode;
}) {
  const [state, setState] = useState<FormState>({ error: "" });
  const [pending, start] = useTransition();
  const { show } = useReplies();
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const fileGoing = useRef(false);

  const submitted = (data: FormData) => {
    const text = String(data.get("text") ?? "").trim();
    const media = data.get("media");
    const textOnly = text !== "" && data.get("uploading") !== "1" && (!media || media === "[]");
    if (!textOnly) {
      if (fileGoing.current) return;
      fileGoing.current = true;
    } else if (box.current) box.current.value = "";
    setState({ error: "" });
    start(async () => {
      if (textOnly) show(text);
      let answer: FormState;
      try {
        answer = await send({ error: "" }, data);
      } finally {
        if (!textOnly) fileGoing.current = false;
      }
      // Anything typed since stays, after a reply that came back.
      const typed = box.current?.value ?? "";
      if (answer.error && textOnly && box.current) box.current.value = `${text} ${typed}`.trim();
      if (!answer.error && !textOnly) {
        form.current?.reset();
        if (box.current && typed.trim() !== text) box.current.value = typed;
      }
      // A reply that went through doesn't hide why an earlier one didn't.
      setState((before) => (before.error && !answer.error ? before : answer));
    });
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitted(new FormData(event.currentTarget));
  };
  const onEarlySubmit = (data: FormData) => {
    keepFields(form.current);
    submitted(data);
  };

  return (
    <form
      ref={form}
      className="anc-chat-form"
      action={onEarlySubmit}
      onSubmit={onSubmit}
      aria-label={`Reply to ${name}`}
      aria-busy={pending}
    >
      <input type="hidden" name="conversation" value={conversationId} />
      <label className="visually-hidden" htmlFor={id}>
        Reply to {name}
      </label>
      <input
        ref={box}
        id={id}
        name="text"
        placeholder={`Reply to ${name}`}
        autoComplete="off"
        maxLength={max}
        disabled={disabled}
      />
      <button type="submit" className="anc-button" disabled={disabled} aria-label="Send">
        <Send size={16} aria-hidden="true" />
        <span>Send</span>
      </button>
      {children}
      <p className={`anc-feedback${state.error ? " is-error" : ""}`} role="status">
        {state.error || (pending ? "" : state.done) || ""}
      </p>
    </form>
  );
}
