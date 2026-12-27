/** Brand collabs on Instagram: who may be invited, and what Meta answers about invites. Pure, so it is unit tested. */

export const mostCollaborators = 3;
export const collabNeedsPage =
  "Brand collabs need Instagram connected through your Facebook Page. Connect it that way in Connect and settings.";

const username = /^[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/;

/**
 * Usernames typed with or without @, or as profile links, separated by commas or spaces. Answers with the names in
 * lower case without repeats, or what is wrong.
 */
export function readCollaborators(text: string, own = ""): { names: string[] } | { problem: string } {
  const names: string[] = [];
  for (const item of text.split(/[\s,;]+/).filter(Boolean)) {
    const name = item
      .toLowerCase()
      .replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//, "")
      .replace(/[/?].*$/, "")
      .replace(/^@/, "");
    if (!username.test(name) || name.includes(".."))
      return { problem: `${item.slice(0, 40)} isn't an Instagram username.` };
    if (own && name === own.toLowerCase()) return { problem: "You can't invite your own account." };
    if (!names.includes(name)) names.push(name);
  }
  if (names.length > mostCollaborators)
    return { problem: `Instagram allows up to ${mostCollaborators} collaborators on a post.` };
  return { names };
}

/** "@brandone, @brandtwo and @brandthree". */
export function atNames(names: string[]) {
  const list = names.map((name) => `@${name}`);
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

/** Meta's documentation spells one status both "Accepted" and "Accpeted", so only its start is read. */
export const isAccepted = (status: unknown) => typeof status === "string" && /^acc/i.test(status);

/**
 * How each invited account answered. Meta leaves out accounts that don't allow collaborator invites, so a name it
 * doesn't mention is "not listed" rather than pending.
 */
export function inviteAnswers(invited: string[], answered: { username?: string; invite_status?: string }[]) {
  return invited.map((name) => {
    const found = answered.find((item) => item.username?.toLowerCase() === name);
    return {
      name,
      state: !found
        ? ("not listed" as const)
        : isAccepted(found.invite_status)
          ? ("accepted" as const)
          : ("pending" as const)
    };
  });
}
