/**
 * Whether a guest is inside the venue, for paying at the counter. Pure, so the server, the settings page and the
 * tests share it. The venue is one or more drawn areas, and a guest's reading must fall inside one of them. The phone
 * reports the position, so this stops orders placed from elsewhere, not someone who fakes their location.
 */

export type GuestSpot = { lat: number; lng: number; accuracy: number };
/** One corner of a drawn ordering area, as [latitude, longitude]. */
export type AreaCorner = [number, number];
/** A drawn ordering area: its corners in order around the edge. */
export type VenueArea = AreaCorner[];
export type VenueSettings = {
  /** Drawn areas around the venue. With none, anyone may pay at the counter. */
  venue_areas?: VenueArea[] | null;
};

export const minAreaCorners = 3;
export const maxAreaCorners = 20;
export const maxVenueAreas = 10;

const earthRadiusM = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function isLatitude(value: number) {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isLongitude(value: number) {
  return Number.isFinite(value) && value >= -180 && value <= 180;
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

/** Whether paying at the counter checks where the guest is: at least one area is drawn. */
export function venueCheckOn(settings: VenueSettings) {
  return parseVenueAreas(settings.venue_areas) !== null;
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

export type SpotCheck = "inside" | "no-location" | "too-far";

/** Whether a guest's reported position is inside one of the drawn areas. No leeway past the edge. */
export function checkSpot(settings: VenueSettings, spot: GuestSpot | null | undefined): SpotCheck {
  const areas = parseVenueAreas(settings.venue_areas);
  if (!areas) return "inside";
  if (!spot || !isLatitude(spot.lat) || !isLongitude(spot.lng) || !Number.isFinite(spot.accuracy)) return "no-location";
  return distanceToAreas(areas, spot) === 0 ? "inside" : "too-far";
}

/**
 * One line for the server log about a pay-at-counter check: the result, how far outside the drawn areas the reading
 * was, and how sure the phone was. No coordinates, so the log never holds where a guest is.
 */
export function spotCheckLog(settings: VenueSettings, spot: GuestSpot | null | undefined) {
  const result = checkSpot(settings, spot);
  const areas = parseVenueAreas(settings.venue_areas);
  if (!spot || !areas || result === "no-location") return `pay at counter location check: ${result}`;
  const outside = Math.round(distanceToAreas(areas, spot));
  return `pay at counter location check: ${result}, ${outside} m outside the drawn areas, phone accuracy ${Math.round(spot.accuracy)} m`;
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
