/**
 * Where the venue is and whether a guest is there, for paying at the counter. Pure, so the server, the settings
 * form and the tests share it. The phone reports the guest's position, so this stops orders placed from far away,
 * not someone who fakes their location.
 */

export type GuestSpot = { lat: number; lng: number; accuracy: number };
export type VenueSettings = { venue_lat: number | null; venue_lng: number | null; venue_radius_m: number };

export const defaultVenueRadius = 50;
export const minVenueRadius = 20;
export const maxVenueRadius = 1000;
/** Phones indoors often report 20-80 m accuracy, so up to this much of it is given to the guest. */
export const maxAccuracyAllowance = 100;

const earthRadiusM = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres between two points, by the haversine formula. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isLatitude(value: number) {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isLongitude(value: number) {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

/** The venue's point, or null when no location is saved (then anyone may pay at the counter). */
export function venuePoint(settings: VenueSettings) {
  const { venue_lat: lat, venue_lng: lng } = settings;
  return lat !== null && lng !== null && isLatitude(lat) && isLongitude(lng) ? { lat, lng } : null;
}

/** The radius in whole metres, kept between the limits the database allows. */
export function venueRadius(value: number) {
  if (!Number.isFinite(value)) return defaultVenueRadius;
  return Math.min(maxVenueRadius, Math.max(minVenueRadius, Math.round(value)));
}

export type SpotCheck = "inside" | "no-location" | "too-far";

/** Whether a guest's reported position counts as being at the venue. */
export function checkSpot(settings: VenueSettings, spot: GuestSpot | null | undefined): SpotCheck {
  const venue = venuePoint(settings);
  if (!venue) return "inside";
  if (!spot || !isLatitude(spot.lat) || !isLongitude(spot.lng) || !Number.isFinite(spot.accuracy)) return "no-location";
  const allowance = Math.min(Math.max(0, spot.accuracy), maxAccuracyAllowance);
  return distanceMeters(venue, spot) <= venueRadius(settings.venue_radius_m) + allowance ? "inside" : "too-far";
}

/** What the guest reads when paying at the counter is refused, or null when they may. */
export function counterSpotRefusal(
  settings: VenueSettings,
  spot: GuestSpot | null | undefined,
  canPayNow: boolean
): string | null {
  const result = checkSpot(settings, spot);
  if (result === "inside") return null;
  const instead = canPayNow ? " Or pay now instead." : "";
  return result === "no-location"
    ? `To pay at the counter, please allow location so we can see you're here.${instead}`
    : `Paying at the counter works only when you're here.${instead}`;
}
