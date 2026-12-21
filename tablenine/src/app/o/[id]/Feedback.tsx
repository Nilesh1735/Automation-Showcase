"use client";

import { Star } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { leaveFeedbackAction } from "./actions";

const maxComment = 500;
const starWords = ["", "Poor", "Not great", "Okay", "Good", "Loved it"];

/**
 * Stars and an optional comment once the order is complete, saved for the owner to read. Guests who give 4 or 5
 * stars are also offered the Google review link, when the venue has one.
 */
export function Feedback({
  orderId,
  token,
  reviewUrl,
  given
}: {
  orderId: string;
  token: string;
  reviewUrl: string;
  /** The stars already given for this order, if any. */
  given: number | null;
}) {
  const [rating, setRating] = useState(given ?? 0);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(given !== null);
  const [error, setError] = useState("");
  const [pending, startSending] = useTransition();
  const name = useId();
  const commentId = useId();

  const send = () => {
    if (rating < 1) return setError("Please pick 1 to 5 stars.");
    setError("");
    startSending(async () => {
      try {
        const result = await leaveFeedbackAction(orderId, token, rating, comment);
        if (result.ok || result.error.startsWith("Thanks")) setSent(true);
        else setError(result.error);
      } catch {
        setError("That didn't save. Reload the page and try again.");
      }
    });
  };

  const google = reviewUrl && rating >= 4 && (
    <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost mt-3 w-full">
      Rate us on Google
    </a>
  );

  if (sent)
    return (
      <div className="mt-5 border-t border-line pt-5" aria-live="polite">
        <p className="flex justify-center gap-1 text-amber-500">
          <span className="sr-only">{`You gave ${rating} of 5 stars.`}</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className={`size-6 ${n <= rating ? "fill-current" : ""}`} aria-hidden />
          ))}
        </p>
        <h3 className="mt-2 font-semibold">Thanks for your rating</h3>
        {google ? (
          <>
            <p className="mt-1 text-sm text-muted">Glad you liked it. Would you share it on Google too?</p>
            {google}
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">We'll pass it on to the team.</p>
        )}
      </div>
    );

  return (
    <div className="mt-5 border-t border-line pt-5">
      <fieldset>
        <legend className="mx-auto font-semibold">How was everything?</legend>
        <div className="mt-2 flex justify-center gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className="grid size-11 cursor-pointer place-items-center rounded-full text-amber-500 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink"
            >
              <input
                type="radio"
                name={name}
                value={n}
                checked={rating === n}
                onChange={() => setRating(n)}
                className="sr-only"
                aria-label={`${n} of 5 stars, ${starWords[n]}`}
              />
              <Star className={`size-8 ${n <= rating ? "fill-current" : ""}`} aria-hidden />
            </label>
          ))}
        </div>
        <p className="mt-1 h-5 text-sm text-muted" aria-hidden>
          {starWords[rating]}
        </p>
      </fieldset>
      {rating > 0 && (
        <div className="mt-3 text-left">
          <label htmlFor={commentId} className="label">
            Anything to tell us? (optional)
          </label>
          <textarea
            id={commentId}
            rows={3}
            className="field py-2.5"
            maxLength={maxComment}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          <button type="button" className="btn btn-ink mt-3 w-full" onClick={send} disabled={pending}>
            {pending ? "Sending…" : "Send"}
          </button>
        </div>
      )}
      {error && (
        <p className="mt-2 text-sm text-nonveg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
