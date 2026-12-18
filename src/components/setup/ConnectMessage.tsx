import { Notice } from "@/components/ui";

const errors: Record<string, string> = {
  "admins-only": "Only owners and admins can connect accounts.",
  state: "The sign-in took too long or came from another tab. Please try again.",
  cancelled: "The sign-in was cancelled.",
  "app-missing": "Save the App ID and App Secret first (in the box below), then connect.",
  token: "Meta didn't accept the sign-in. The Logs below say why.",
  pages: "Your Pages couldn't be listed. The Logs below say why.",
  "no-pages": "That Facebook profile doesn't manage any Page, or no Page was ticked when asked.",
  page: "The Page couldn't be connected. Try Subscribe again, or connect again.",
  subscribe: "Connected, but live updates couldn't be switched on. Press Subscribe again.",
  "no-instagram":
    "Signed in, but none of your Pages has an Instagram professional account linked. Link it in the Page's settings (Linked accounts), then connect again."
};
const dones: Record<string, string> = {
  connected: "Connected.",
  "choose-page": "Signed in. Choose the Page to connect below."
};

/** The line shown after Meta sends the person back from signing in. */
export function ConnectMessage({ error, done }: { error: string; done: string }) {
  if (errors[error]) return <Notice>{errors[error]}</Notice>;
  if (dones[done]) return <Notice>{dones[done]}</Notice>;
  return null;
}
