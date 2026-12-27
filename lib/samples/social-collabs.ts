import { cleanText, isRecord } from "@/lib/samples/common";

/** Brand collabs in the SyncNine sample: inviting other Instagram accounts to a post, and answering their invites. */

export const mostCollaborators = 3;
export type CollabAnswer = "waiting" | "accepted" | "declined";
export type Collaborator = { username: string; answer: CollabAnswer };
/** Another account inviting this one to its post. */
export type CollabInvite = { id: string; username: string; caption: string; at: string; answer: CollabAnswer };

export const collabAnswers: Record<CollabAnswer, string> = {
  waiting: "waiting for an answer",
  accepted: "accepted",
  declined: "declined"
};

const usernamePattern = /^[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/;

/** Usernames typed with or without @, or as profile links, separated by commas or spaces. */
export function readCollaborators(text: string): { names: string[]; problem: string } {
  const names: string[] = [];
  for (const item of text.split(/[\s,;]+/).filter(Boolean)) {
    const name = item
      .toLowerCase()
      .replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//, "")
      .replace(/[/?].*$/, "")
      .replace(/^@/, "");
    if (!usernamePattern.test(name) || name.includes("..")) {
      return { names: [], problem: `${cleanText(item, 40)} isn't an Instagram username.` };
    }
    if (!names.includes(name)) names.push(name);
  }
  return names.length > mostCollaborators
    ? { names: [], problem: `Instagram allows up to ${mostCollaborators} collaborators on a post.` }
    : { names, problem: "" };
}

/** "@one, @two and @three". */
export function atNames(names: string[]) {
  const list = names.map((name) => `@${name}`);
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

const isAnswer = (value: unknown): value is CollabAnswer => ["waiting", "accepted", "declined"].includes(value as string);

export const isCollaborator = (value: unknown): value is Collaborator =>
  isRecord(value) && typeof value.username === "string" && isAnswer(value.answer);

export const isCollabInvite = (value: unknown): value is CollabInvite =>
  isRecord(value) &&
  [value.id, value.username, value.caption, value.at].every((item) => typeof item === "string") &&
  isAnswer(value.answer);
