"use client";

import { ExternalLink, LocateFixed } from "lucide-react";
import { useState } from "react";
import { isLatitude, isLongitude, maxVenueRadius, minVenueRadius } from "@/lib/venue";

/** Six decimal places is about 10 cm, more than a phone can tell. */
const coordinate = (value: number) => String(Math.round(value * 1e6) / 1e6);

/** A Google Maps link that drops a pin on the point, or null until both numbers are valid. */
function mapLink(latText: string, lngText: string) {
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!latText.trim() || !lngText.trim() || !isLatitude(lat) || !isLongitude(lng)) return null;
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

/**
 * The venue's location for the pay-at-counter check. The owner taps the button while standing in the venue, so the
 * point comes from the same kind of phone reading guests send.
 */
export function VenueFields({ lat, lng, radius }: { lat: number | null; lng: number | null; radius: number }) {
  const [latText, setLatText] = useState(lat === null ? "" : coordinate(lat));
  const [lngText, setLngText] = useState(lng === null ? "" : coordinate(lng));
  const [status, setStatus] = useState("");
  const [locating, setLocating] = useState(false);
  const map = mapLink(latText, lngText);

  const locateHere = () => {
    if (!("geolocation" in navigator)) return setStatus("This browser can't share its location.");
    setLocating(true);
    setStatus("Finding this device's location...");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        setLatText(coordinate(coords.latitude));
        setLngText(coordinate(coords.longitude));
        setStatus(`Location found, accurate to about ${Math.round(coords.accuracy)} m. Save to keep it.`);
      },
      (problem) => {
        setLocating(false);
        setStatus(
          problem.code === problem.PERMISSION_DENIED
            ? "Location is blocked for this site. Allow it in the browser and try again."
            : "We couldn't find this device's location. Try again near a window."
        );
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }
    );
  };

  const clear = () => {
    setLatText("");
    setLngText("");
    setStatus("Cleared. Save to let guests pay at the counter from anywhere.");
  };

  return (
    <div className="mt-4 space-y-4">
      <p className="text-sm text-muted">
        Stand inside your restaurant or cafe and tap the button. Guests who choose to pay at the counter must then be
        this close. Paying now by UPI or online works from anywhere.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ink" onClick={locateHere} disabled={locating}>
          <LocateFixed className="size-4" aria-hidden />
          Use this device's location
        </button>
        {(latText || lngText) && (
          <button type="button" className="btn btn-ghost" onClick={clear}>
            Clear
          </button>
        )}
      </div>
      <p className="text-sm" role="status" aria-live="polite">
        {status}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="venue_lat" className="label">
            Latitude
          </label>
          <input
            id="venue_lat"
            name="venue_lat"
            className="field"
            inputMode="decimal"
            maxLength={20}
            value={latText}
            onChange={(event) => setLatText(event.target.value)}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="venue_lng" className="label">
            Longitude
          </label>
          <input
            id="venue_lng"
            name="venue_lng"
            className="field"
            inputMode="decimal"
            maxLength={20}
            value={lngText}
            onChange={(event) => setLngText(event.target.value)}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="venue_radius_m" className="label">
            Distance allowed (metres)
          </label>
          <input
            id="venue_radius_m"
            name="venue_radius_m"
            className="field"
            type="number"
            inputMode="numeric"
            min={minVenueRadius}
            max={maxVenueRadius}
            step={1}
            defaultValue={radius}
          />
        </div>
      </div>
      {map && (
        <a
          href={map}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline"
        >
          Open in Google Maps
          <ExternalLink className="size-4" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
      <p className="text-xs text-muted">
        Check the pin sits on your restaurant or cafe. Leave the location empty to skip the check. Phone locations
        indoors can be off by 20 to 80 m, so a little extra is allowed.
      </p>
    </div>
  );
}
