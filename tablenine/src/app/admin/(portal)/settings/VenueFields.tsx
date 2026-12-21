import { ExternalLink } from "lucide-react";
import type { VenueArea } from "@/lib/venue";

/** Six decimal places is about 10 cm, more than a phone can tell. */
const coordinate = (value: number) => String(Math.round(value * 1e6) / 1e6);

/** The middle of a drawn area, for a map link. */
function areaMiddle(area: VenueArea) {
  const lat = area.reduce((sum, [value]) => sum + value, 0) / area.length;
  const lng = area.reduce((sum, [, value]) => sum + value, 0) / area.length;
  return `https://www.google.com/maps/search/?api=1&query=${coordinate(lat)},${coordinate(lng)}`;
}

/**
 * The drawn areas guests must be inside to pay at the counter. They're set up with us, so the owner can see and remove
 * them here but not draw them.
 */
export function VenueFields({ areas }: { areas: VenueArea[] | null }) {
  if (!areas) {
    return (
      <p className="mt-4 text-sm text-muted">
        No area is drawn around your venue, so guests can pay at the counter from anywhere. Ask us to draw one. Paying
        now by UPI or online always works from anywhere.
      </p>
    );
  }
  const one = areas.length === 1;
  return (
    <div className="mt-4 space-y-2 text-sm">
      <p className="font-semibold">
        {one ? "An area is drawn around your venue." : `${areas.length} areas are drawn around your venue.`}
      </p>
      <p className="text-muted">
        Guests can pay at the counter only when their phone shows them inside {one ? "it" : "one of them"}. Paying now
        by UPI or online works from anywhere.
      </p>
      <ul>
        {areas.map((area, index) => (
          <li key={areaMiddle(area)}>
            <a
              href={areaMiddle(area)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 font-semibold underline"
            >
              {one ? "See it in Google Maps" : `See area ${index + 1} in Google Maps`}
              <ExternalLink className="size-4" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" name="venue_area_remove" className="size-5" />
        {one ? "Remove the drawn area when I save" : "Remove the drawn areas when I save"}
      </label>
    </div>
  );
}
