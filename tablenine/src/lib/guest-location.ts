import type { GuestSpot } from "@/lib/venue";

/**
 * The phone's position for the pay-at-counter check, or null when the guest blocks it or the phone can't tell.
 * The server decides; a null just gets the "allow location" message back. Always a fresh reading: a saved one could
 * be from before the guest walked out.
 */
export function currentSpot(): Promise<GuestSpot | null> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 }
    );
  });
}
