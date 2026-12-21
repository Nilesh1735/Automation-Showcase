/**
 * Where the venue is and whether a guest is there, for paying at the counter. Pure, so the server, the settings
 * form and the tests share it. The phone reports the guest's position, so this stops orders placed from far away,
 * not someone who fakes their location.
 */

export type GuestSpot = { lat: number; lng: number; accuracy: number };
/** One corner of a drawn ordering area, as [latitude, longitude]. */
export type AreaCorner = [number, number];
/** A drawn ordering area: its corners in order around the edge. */
export type VenueArea = AreaCorner[];
export type VenueSettings = {
  venue_lat: number | null;
  venue_lng: number | null;
  venue_radius_m: number;
  /** Drawn areas around the venue. When set they replace the point and distance. */
  venue_areas?: VenueArea[] | null;
};

export const defaultVenueRadius = 50;
export const minVenueRadius = 20;
export const maxVenueRadius = 1000;
/** Phones indoors often report 20-80 m accuracy, so up to this much of it is given to the guest. */
export const maxAccuracyAllowance = 100;
/** A drawn area is tight on purpose: a guest whose phone is unsure gets at most this much beyond its edge. */
export const areaAccuracyAllowance = 15;
export const minAreaCorners = 3;
export const maxAreaCorners = 20;
export const maxVenueAreas = 10;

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

/** A drawn area from the database: 3 to 20 valid [latitude, longitude] corners, or null. */
export function parseVenueArea(value: unknown): VenueArea | null {
  if (!Array.isArray(value) || value.length < minAreaCorners || value.length > maxAreaCorners) return null;
  const corners: AreaCorner[] = [];
  for (const corner of value) {
    if (!Array.isArray(corner) || corner.length !== 2) return null;
    const [lat, lng] = corner.map(Number);
    if (!isLatitude(lat) || !isLongitude(lng)) return null;
    corners.push([lat, lng]);
  }
  return corners;
}

/** The drawn areas from the database, keeping only valid ones, or null when there are none. */
export function parseVenueAreas(value: unknown): VenueArea[] | null {
  if (!Array.isArray(value)) return null;
  const areas = value
    .slice(0, maxVenueAreas)
    .map(parseVenueArea)
    .filter((area): area is VenueArea => area !== null);
  return areas.length > 0 ? areas : null;
}

/** Whether paying at the counter checks where the guest is: a drawn area or a point is saved. */
export function venueCheckOn(settings: VenueSettings) {
  return parseVenueAreas(settings.venue_areas) !== null || venuePoint(settings) !== null;
}

/** Metres east (x) and north (y) of a reference point. Flat is close enough across a building. */
function flat(reference: { lat: number; lng: number }, point: { lat: number; lng: number }) {
  return {
    x: radians(point.lng - reference.lng) * earthRadiusM * Math.cos(radians(reference.lat)),
    y: radians(point.lat - reference.lat) * earthRadiusM
  };
}

/** Metres from a point to a drawn area: 0 inside it, otherwise the distance to its nearest edge. */
export function distanceToArea(area: VenueArea, point: { lat: number; lng: number }) {
  const corners = area.map(([lat, lng]) => flat(point, { lat, lng }));
  let inside = false;
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const a = corners[i] as { x: number; y: number };
    const b = corners[j] as { x: number; y: number };
    if (a.y > 0 !== b.y > 0 && 0 < ((b.x - a.x) * (0 - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / length));
    nearest = Math.min(nearest, Math.hypot(a.x + t * dx, a.y + t * dy));
  }
  return inside ? 0 : nearest;
}

/** Metres from a point to the nearest of several drawn areas: 0 inside any of them. */
export function distanceToAreas(areas: VenueArea[], point: { lat: number; lng: number }) {
  return Math.min(...areas.map((area) => distanceToArea(area, point)));
}

/** The radius in whole metres, kept between the limits the database allows. */
export function venueRadius(value: number) {
  if (!Number.isFinite(value)) return defaultVenueRadius;
  return Math.min(maxVenueRadius, Math.max(minVenueRadius, Math.round(value)));
}

export type SpotCheck = "inside" | "no-location" | "too-far";

/** Whether a guest's reported position counts as being at the venue. */
export function checkSpot(settings: VenueSettings, spot: GuestSpot | null | undefined): SpotCheck {
  const areas = parseVenueAreas(settings.venue_areas);
  const venue = venuePoint(settings);
  if (!areas && !venue) return "inside";
  if (!spot || !isLatitude(spot.lat) || !isLongitude(spot.lng) || !Number.isFinite(spot.accuracy)) return "no-location";
  const accuracy = Math.max(0, spot.accuracy);
  if (areas) return distanceToAreas(areas, spot) <= Math.min(accuracy, areaAccuracyAllowance) ? "inside" : "too-far";
  if (!venue) return "inside";
  const allowance = Math.min(accuracy, maxAccuracyAllowance);
  return distanceMeters(venue, spot) <= venueRadius(settings.venue_radius_m) + allowance ? "inside" : "too-far";
}

/**
 * One line for the server log about a pay-at-counter check: the result, how far outside the area or distance the
 * reading was, and how sure the phone was. No coordinates, so the log never holds where a guest is.
 */
export function spotCheckLog(settings: VenueSettings, spot: GuestSpot | null | undefined) {
  const result = checkSpot(settings, spot);
  if (!spot || result === "no-location") return `pay at counter location check: ${result}`;
  const areas = parseVenueAreas(settings.venue_areas);
  const venue = venuePoint(settings);
  const outside = areas
    ? distanceToAreas(areas, spot)
    : venue
      ? Math.max(0, distanceMeters(venue, spot) - venueRadius(settings.venue_radius_m))
      : 0;
  return `pay at counter location check: ${result}, ${Math.round(outside)} m outside ${areas ? "the drawn areas" : "the distance"}, phone accuracy ${Math.round(spot.accuracy)} m`;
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
    : `Please come inside to pay at the counter.${instead}`;
}
