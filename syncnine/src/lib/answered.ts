import { unstable_rethrow } from "next/navigation";
import type { FormState } from "@/lib/forms";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

/**
 * A form's server action that always answers. When the internet drops or the server fails, the form says `words` and
 * keeps what was typed, instead of the whole page giving way to the error page.
 */
export function answered(
  action: Action,
  words = "No answer came back. Check your internet, and look whether it was saved before you try again."
): Action {
  return async (state, form) => {
    try {
      return await action(state, form);
    } catch (error) {
      // Next.js sends people to another page with an error of its own.
      unstable_rethrow(error);
      return { error: words, at: Date.now() };
    }
  };
}

/**
 * For a submit pressed before the page was ready: React holds it (the form's `action`) and hands it over once it can
 * run, so nothing typed goes into the address bar. React then clears the form; this stops that one reset, because
 * these forms keep their fields until the answer says it worked.
 */
export function keepFields(form: HTMLFormElement | null) {
  form?.addEventListener("reset", (event) => event.preventDefault(), { once: true });
}
