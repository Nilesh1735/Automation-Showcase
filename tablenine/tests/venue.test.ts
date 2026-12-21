import { describe, expect, it } from "vitest";
import {
  checkSpot,
  counterSpotRefusal,
  distanceMeters,
  maxAccuracyAllowance,
  venuePoint,
  venueRadius
} from "@/lib/venue";

// Connaught Place, New Delhi. 0.0001 degrees of latitude is about 11.1 m.
const venue = { venue_lat: 28.6315, venue_lng: 77.2167, venue_radius_m: 50 };
const north = (metres: number) => ({ lat: venue.venue_lat + metres / 111_195, lng: venue.venue_lng });

describe("distanceMeters", () => {
  it("is zero for the same point", () => {
    expect(distanceMeters({ lat: 10, lng: 20 }, { lat: 10, lng: 20 })).toBe(0);
  });

  it("measures short distances to within a metre", () => {
    const here = { lat: venue.venue_lat, lng: venue.venue_lng };
    expect(distanceMeters(here, north(50))).toBeCloseTo(50, 0);
    expect(distanceMeters(here, north(300))).toBeCloseTo(300, 0);
  });

  it("measures long distances (Delhi to Mumbai, about 1,150 km)", () => {
    const km = distanceMeters({ lat: 28.6139, lng: 77.209 }, { lat: 19.076, lng: 72.8777 }) / 1000;
    expect(km).toBeGreaterThan(1100);
    expect(km).toBeLessThan(1200);
  });
});

describe("checkSpot", () => {
  it("lets anyone in when no venue location is saved", () => {
    const none = { venue_lat: null, venue_lng: null, venue_radius_m: 50 };
    expect(venuePoint(none)).toBeNull();
    expect(checkSpot(none, null)).toBe("inside");
  });

  it("asks for a location when the venue has one", () => {
    expect(checkSpot(venue, null)).toBe("no-location");
    expect(checkSpot(venue, undefined)).toBe("no-location");
    expect(checkSpot(venue, { lat: Number.NaN, lng: 77, accuracy: 10 })).toBe("no-location");
  });

  it("accepts a guest inside the radius", () => {
    expect(checkSpot(venue, { ...north(30), accuracy: 5 })).toBe("inside");
  });

  it("gives the guest the phone's accuracy, up to a limit", () => {
    expect(checkSpot(venue, { ...north(90), accuracy: 5 })).toBe("too-far");
    expect(checkSpot(venue, { ...north(90), accuracy: 50 })).toBe("inside");
    const far = 50 + maxAccuracyAllowance + 20;
    expect(checkSpot(venue, { ...north(far), accuracy: 5000 })).toBe("too-far");
  });

  it("refuses a guest across town", () => {
    expect(checkSpot(venue, { lat: 28.5355, lng: 77.391, accuracy: 10 })).toBe("too-far");
  });
});

describe("counterSpotRefusal", () => {
  it("says nothing when the guest is there", () => {
    expect(counterSpotRefusal(venue, { ...north(10), accuracy: 10 }, true)).toBeNull();
  });

  it("offers paying now only when there is another way to pay", () => {
    expect(counterSpotRefusal(venue, null, true)).toMatch(/allow location.*pay now instead/);
    expect(counterSpotRefusal(venue, null, false)).not.toMatch(/pay now/);
    expect(counterSpotRefusal(venue, { ...north(500), accuracy: 10 }, true)).toMatch(/only when you're here/);
  });
});

describe("venueRadius", () => {
  it("keeps the radius within the database's limits", () => {
    expect(venueRadius(50)).toBe(50);
    expect(venueRadius(5)).toBe(20);
    expect(venueRadius(5000)).toBe(1000);
    expect(venueRadius(Number.NaN)).toBe(50);
    expect(venueRadius(49.6)).toBe(50);
  });
});
