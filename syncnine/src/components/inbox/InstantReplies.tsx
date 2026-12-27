"use client";

import { createContext, type ReactNode, useContext, useOptimistic } from "react";

type Reply = { id: string; text: string };

const Replies = createContext<{ sending: Reply[]; show: (text: string) => void }>({ sending: [], show: () => {} });

/** Replies on their way, shared by a chat's log and its reply box. Each goes when the server has answered. */
export function InstantReplies({ children }: { children: ReactNode }) {
  const [sending, show] = useOptimistic<Reply[], string>([], (list, text) => [
    ...list,
    { id: `sending-${list.length}`, text }
  ]);
  return <Replies value={{ sending, show }}>{children}</Replies>;
}

export const useReplies = () => useContext(Replies);
