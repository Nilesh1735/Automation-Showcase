"use client";

import { useCallback, useId, useRef, useState } from "react";
import { MediaPicker } from "@/components/MediaPicker";
import { useFormReset } from "@/components/useFormReset";

type Social = "instagram" | "facebook";

const kindNames = {
  text: "Text only",
  photo: "Photo",
  video: "Video",
  reel: "Reel",
  story: "Story",
  carousel: "Carousel"
} as const;
type Kind = keyof typeof kindNames;

/** Which kinds each channel takes. Facebook: text, photo, video, several photos. Instagram: photo, reel, story, carousel. */
const kindsFor = (channels: Social[]): Kind[] => {
  const facebook: Kind[] = ["text", "photo", "video", "carousel"];
  const instagram: Kind[] = ["photo", "reel", "story", "carousel"];
  if (channels.length === 2) return ["photo", "carousel"];
  return channels[0] === "facebook" ? facebook : instagram;
};

/** A new post: where, what kind, caption, files, collaborators and when. */
export function PostForm({
  fixed,
  collab,
  connected,
  defaultTime
}: {
  fixed?: Social;
  /** On the Brand collabs page: at least one account must be invited, and stories are left out. */
  collab?: boolean;
  connected: Record<Social, boolean>;
  defaultTime: string;
}) {
  const id = useId();
  const [channels, setChannels] = useState<Social[]>(
    fixed ? [fixed] : (["instagram", "facebook"] as Social[]).filter((item) => connected[item])
  );
  const [kind, setKind] = useState<Kind>("photo");
  const [caption, setCaption] = useState("");
  const [when, setWhen] = useState<"now" | "later" | "draft">("now");
  const anchor = useRef<HTMLTextAreaElement>(null);
  useFormReset(
    anchor,
    useCallback(() => {
      setCaption("");
      setWhen("now");
    }, [])
  );
  const kinds = kindsFor(channels.length ? channels : ["instagram"]).filter((item) => !collab || item !== "story");
  const chosen = kinds.includes(kind) ? kind : (kinds[0] ?? "photo");
  const instagram = channels.includes("instagram");
  const accept =
    chosen === "photo"
      ? instagram
        ? "image/jpeg"
        : "image/jpeg,image/png"
      : chosen === "video" || chosen === "reel"
        ? "video/mp4,video/quicktime"
        : chosen === "carousel" && !instagram
          ? "image/jpeg,image/png"
          : instagram
            ? "image/jpeg,video/mp4,video/quicktime"
            : "image/jpeg,image/png,video/mp4,video/quicktime";
  const max = chosen === "carousel" ? 10 : chosen === "text" ? 0 : 1;
  const toggle = (channel: Social) =>
    setChannels((list) => (list.includes(channel) ? list.filter((item) => item !== channel) : [...list, channel]));

  return (
    <>
      {fixed ? (
        <input type="hidden" name="channel" value={fixed} />
      ) : (
        <fieldset>
          <legend>Post to</legend>
          <div className="anc-choice">
            {(["instagram", "facebook"] as Social[]).map((channel) => (
              <label key={channel} className="anc-check">
                <input
                  type="checkbox"
                  name="channel"
                  value={channel}
                  checked={channels.includes(channel)}
                  onChange={() => toggle(channel)}
                  disabled={!connected[channel]}
                />
                <span>
                  {channel === "instagram" ? "Instagram" : "Facebook"}
                  {connected[channel] ? "" : " (not connected)"}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label htmlFor={`${id}-kind`}>Kind of post</label>
      <select id={`${id}-kind`} name="kind" value={chosen} onChange={(event) => setKind(event.target.value as Kind)}>
        {kinds.map((item) => (
          <option key={item} value={item}>
            {item === "carousel" && !instagram ? "Several photos" : kindNames[item]}
          </option>
        ))}
      </select>
      {chosen !== "story" && (
        <>
          <label htmlFor={`${id}-caption`}>{chosen === "text" ? "Post" : "Caption"}</label>
          <textarea
            ref={anchor}
            id={`${id}-caption`}
            name="caption"
            rows={5}
            maxLength={2200}
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            aria-describedby={`${id}-caption-help`}
          />
          <p id={`${id}-caption-help`} className="anc-field-help">
            {caption.length} of 2,200 characters.{instagram ? " Instagram allows up to 30 hashtags." : ""}
          </p>
        </>
      )}
      {max > 0 && (
        <MediaPicker
          key={`${chosen}-${instagram}`}
          max={max}
          accept={accept}
          label={
            chosen === "carousel"
              ? "Photos and videos (2 to 10)"
              : chosen === "photo"
                ? "Photo"
                : chosen === "story"
                  ? "Photo or video"
                  : "Video"
          }
          help={instagram ? "Instagram takes JPEG photos and MP4 or MOV videos." : undefined}
        />
      )}
      {instagram && chosen !== "story" && (
        <>
          {collab && <input type="hidden" name="collab" value="1" />}
          <label htmlFor={`${id}-collaborators`}>
            Invite collaborators{collab ? "" : " (optional)"}
            {fixed ? "" : ", Instagram only"}
          </label>
          <input
            id={`${id}-collaborators`}
            name="collaborators"
            maxLength={300}
            required={collab}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="@username, @username"
            aria-describedby={`${id}-collaborators-help`}
          />
          <p id={`${id}-collaborators-help`} className="anc-field-help">
            Up to 3 Instagram accounts. The post shows on their profile too once they accept.
          </p>
          <label className="anc-check" htmlFor={`${id}-paid`}>
            <input id={`${id}-paid`} type="checkbox" name="paid_partnership" />
            <span>Show Instagram&apos;s &quot;Paid partnership&quot; label</span>
          </label>
        </>
      )}
      <fieldset>
        <legend>When</legend>
        <div className="anc-choice">
          <label className="anc-check">
            <input type="radio" name="when" value="now" checked={when === "now"} onChange={() => setWhen("now")} />
            <span>Post now</span>
          </label>
          <label className="anc-check">
            <input
              type="radio"
              name="when"
              value="later"
              checked={when === "later"}
              onChange={() => setWhen("later")}
            />
            <span>Schedule</span>
          </label>
          <label className="anc-check">
            <input
              type="radio"
              name="when"
              value="draft"
              checked={when === "draft"}
              onChange={() => setWhen("draft")}
            />
            <span>Save as a draft</span>
          </label>
        </div>
      </fieldset>
      {when === "later" && (
        <>
          <label htmlFor={`${id}-at`}>Post at (your time zone)</label>
          <input id={`${id}-at`} type="datetime-local" name="publish_at" defaultValue={defaultTime} required />
          <label className="anc-check" htmlFor={`${id}-repeat`}>
            <input id={`${id}-repeat`} type="checkbox" name="repeat_weekly" />
            <span>Repeat every week</span>
          </label>
        </>
      )}
    </>
  );
}
