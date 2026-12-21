import { describe, expect, it } from "vitest";
import {
  areaAccuracyAllowance,
  type AreaCorner,
  checkSpot,
  counterSpotRefusal,
  distanceMeters,
  distanceToArea,
  distanceToAreas,
  maxAccuracyAllowance,
  parseVenueArea,
  parseVenueAreas,
  spotCheckLog,
  venueCheckOn,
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
    expect(counterSpotRefusal(venue, { ...north(500), accuracy: 10 }, true)).toMatch(
      /Please come inside to pay at the counter/
    );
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

describe("a drawn area", () => {
  // Cafyara, Civil Lines, Prayagraj: about 11 m by 23 m.
  const cafyara: AreaCorner[] = [
    [25.4554593, 81.8355245],
    [25.4554497, 81.8356331],
    [25.4552537, 81.835569],
    [25.4552655, 81.8355219]
  ];
  const settings = { venue_lat: null, venue_lng: null, venue_radius_m: 50, venue_areas: [cafyara] };
  const middle = { lat: 25.45535705, lng: 81.83556213 };
  /** Metres north of the area's top edge, at the same longitude. */
  const aboveTop = (metres: number) => ({ lat: 25.4554545 + metres / 111_195, lng: 81.83558 });

  it("reads only 3 to 20 valid corners", () => {
    expect(parseVenueArea(cafyara)).toEqual(cafyara);
    expect(parseVenueArea(cafyara.slice(0, 2))).toBeNull();
    expect(parseVenueArea([...cafyara, [95, 81]])).toBeNull();
    expect(parseVenueArea(Array.from({ length: 21 }, () => [25.45, 81.83]))).toBeNull();
    expect(parseVenueArea("not an area")).toBeNull();
    expect(parseVenueArea(null)).toBeNull();
  });

  it("turns the check on by itself", () => {
    expect(venueCheckOn(settings)).toBe(true);
    expect(venueCheckOn({ ...settings, venue_areas: null })).toBe(false);
    expect(checkSpot(settings, null)).toBe("no-location");
  });

  it("measures 0 inside and the distance to the nearest edge outside", () => {
    expect(distanceToArea(cafyara, middle)).toBe(0);
    expect(distanceToArea(cafyara, aboveTop(10))).toBeCloseTo(10, 0);
  });

  it("accepts a guest inside, even with a poor reading", () => {
    expect(checkSpot(settings, { ...middle, accuracy: 0 })).toBe("inside");
    expect(checkSpot(settings, { ...middle, accuracy: 80 })).toBe("inside");
  });

  it("gives an unsure phone a little room past the edge, and no more", () => {
    expect(checkSpot(settings, { ...aboveTop(10), accuracy: 5 })).toBe("too-far");
    expect(checkSpot(settings, { ...aboveTop(10), accuracy: 12 })).toBe("inside");
    expect(checkSpot(settings, { ...aboveTop(areaAccuracyAllowance + 5), accuracy: 100 })).toBe("too-far");
  });

  it("replaces the point and distance", () => {
    const both = { venue_lat: middle.lat, venue_lng: middle.lng, venue_radius_m: 1000, venue_areas: [cafyara] };
    expect(checkSpot(both, { ...aboveTop(40), accuracy: 1 })).toBe("too-far");
  });

  it("asks a guest outside to come inside", () => {
    expect(counterSpotRefusal(settings, { ...aboveTop(40), accuracy: 1 }, true)).toBe(
      "Please come inside to pay at the counter. Or pay now instead."
    );
    expect(counterSpotRefusal(settings, { ...middle, accuracy: 10 }, true)).toBeNull();
  });
});

describe("several drawn areas", () => {
  const cafyara: AreaCorner[] = [
    [25.4554593, 81.8355245],
    [25.4554497, 81.8356331],
    [25.4552537, 81.835569],
    [25.4552655, 81.8355219]
  ];
  // A square of about 11 m around a second spot, about 1.7 km away.
  const second: AreaCorner[] = [
    [25.469025, 81.827],
    [25.469025, 81.8271],
    [25.468925, 81.8271],
    [25.468925, 81.827]
  ];
  const settings = { venue_lat: null, venue_lng: null, venue_radius_m: 50, venue_areas: [cafyara, second] };

  it("keeps the valid areas and drops the rest", () => {
    expect(parseVenueAreas([cafyara, second])).toEqual([cafyara, second]);
    expect(parseVenueAreas([cafyara, [[1, 2]], "no"])).toEqual([cafyara]);
    expect(parseVenueAreas([[[1, 2]]])).toBeNull();
    expect(parseVenueAreas([])).toBeNull();
    expect(parseVenueAreas(cafyara)).toBeNull();
    expect(parseVenueAreas(Array.from({ length: 12 }, () => second))).toHaveLength(10);
  });

  it("accepts a guest inside any of them", () => {
    expect(checkSpot(settings, { lat: 25.45535705, lng: 81.83556213, accuracy: 10 })).toBe("inside");
    expect(checkSpot(settings, { lat: 25.468975, lng: 81.82705, accuracy: 10 })).toBe("inside");
  });

  it("refuses a guest outside all of them", () => {
    expect(checkSpot(settings, { lat: 25.4622, lng: 81.8313, accuracy: 10 })).toBe("too-far");
    expect(distanceToAreas([cafyara, second], { lat: 25.468975, lng: 81.82705 })).toBe(0);
  });
});

describe("spotCheckLog", () => {
  const area: AreaCorner[] = [
    [25.469025, 81.827],
    [25.469025, 81.8271],
    [25.468925, 81.8271],
    [25.468925, 81.827]
  ];
  const settings = { venue_lat: null, venue_lng: null, venue_radius_m: 50, venue_areas: [area] };

  it("says how far outside and how sure the phone was, without coordinates", () => {
    const line = spotCheckLog(settings, { lat: 25.469025 + 20 / 111_195, lng: 81.82705, accuracy: 8.4 });
    expect(line).toBe("pay at counter location check: too-far, 20 m outside the drawn areas, phone accuracy 8 m");
    expect(line).not.toMatch(/25\.4|81\.8/);
    expect(spotCheckLog(settings, { lat: 25.468975, lng: 81.82705, accuracy: 5 })).toMatch(
      /^pay at counter location check: inside, 0 m/
    );
    expect(spotCheckLog(settings, null)).toBe("pay at counter location check: no-location");
  });
});
