import { describe, expect, it } from "vitest";
import {
  type AreaCorner,
  checkSpot,
  counterSpotRefusal,
  distanceToArea,
  distanceToAreas,
  parseVenueArea,
  parseVenueAreas,
  spotCheckLog,
  venueCheckOn
} from "@/lib/venue";

// Cafyara, Civil Lines, Prayagraj: about 11 m by 23 m. 0.0001 degrees of latitude is about 11.1 m.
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
const settings = { venue_areas: [cafyara] };
const middle = { lat: 25.45535705, lng: 81.83556213 };
/** Metres north of Cafyara's top edge, at the same longitude. */
const aboveTop = (metres: number) => ({ lat: 25.4554545 + metres / 111_195, lng: 81.83558 });

describe("reading drawn areas", () => {
  it("reads only 3 to 20 valid corners", () => {
    expect(parseVenueArea(cafyara)).toEqual(cafyara);
    expect(parseVenueArea(cafyara.slice(0, 2))).toBeNull();
    expect(parseVenueArea([...cafyara, [95, 81]])).toBeNull();
    expect(parseVenueArea(Array.from({ length: 21 }, () => [25.45, 81.83]))).toBeNull();
    expect(parseVenueArea("not an area")).toBeNull();
    expect(parseVenueArea(null)).toBeNull();
  });

  it("keeps the valid areas and drops the rest", () => {
    expect(parseVenueAreas([cafyara, second])).toEqual([cafyara, second]);
    expect(parseVenueAreas([cafyara, [[1, 2]], "no"])).toEqual([cafyara]);
    expect(parseVenueAreas([[[1, 2]]])).toBeNull();
    expect(parseVenueAreas([])).toBeNull();
    expect(parseVenueAreas(cafyara)).toBeNull();
    expect(parseVenueAreas(Array.from({ length: 12 }, () => second))).toHaveLength(10);
  });
});

describe("distanceToArea", () => {
  it("measures 0 inside and the distance to the nearest edge outside", () => {
    expect(distanceToArea(cafyara, middle)).toBe(0);
    expect(distanceToArea(cafyara, aboveTop(10))).toBeCloseTo(10, 0);
    expect(distanceToAreas([cafyara, second], { lat: 25.468975, lng: 81.82705 })).toBe(0);
  });
});

describe("checkSpot", () => {
  it("lets anyone in when no area is drawn", () => {
    expect(venueCheckOn({ venue_areas: null })).toBe(false);
    expect(venueCheckOn({})).toBe(false);
    expect(checkSpot({ venue_areas: null }, null)).toBe("inside");
  });

  it("asks for a location when an area is drawn", () => {
    expect(venueCheckOn(settings)).toBe(true);
    expect(checkSpot(settings, null)).toBe("no-location");
    expect(checkSpot(settings, undefined)).toBe("no-location");
    expect(checkSpot(settings, { lat: Number.NaN, lng: 81, accuracy: 10 })).toBe("no-location");
  });

  it("accepts a reading inside, whatever the phone's accuracy", () => {
    expect(checkSpot(settings, { ...middle, accuracy: 0 })).toBe("inside");
    expect(checkSpot(settings, { ...middle, accuracy: 80 })).toBe("inside");
    expect(checkSpot(settings, { ...aboveTop(-1), accuracy: 30 })).toBe("inside");
  });

  it("refuses any reading outside, with no extra metres for an unsure phone", () => {
    expect(checkSpot(settings, { ...aboveTop(1), accuracy: 5 })).toBe("too-far");
    expect(checkSpot(settings, { ...aboveTop(3), accuracy: 50 })).toBe("too-far");
    expect(checkSpot(settings, { ...aboveTop(10), accuracy: 1000 })).toBe("too-far");
  });

  it("accepts a guest inside any of several areas and refuses one between them", () => {
    const both = { venue_areas: [cafyara, second] };
    expect(checkSpot(both, { ...middle, accuracy: 10 })).toBe("inside");
    expect(checkSpot(both, { lat: 25.468975, lng: 81.82705, accuracy: 10 })).toBe("inside");
    expect(checkSpot(both, { lat: 25.4622, lng: 81.8313, accuracy: 10 })).toBe("too-far");
  });
});

describe("counterSpotRefusal", () => {
  it("says nothing when the guest is inside", () => {
    expect(counterSpotRefusal(settings, { ...middle, accuracy: 10 }, true)).toBeNull();
  });

  it("asks a guest outside to come inside, offering paying now only when there is another way to pay", () => {
    expect(counterSpotRefusal(settings, { ...aboveTop(40), accuracy: 1 }, true)).toBe(
      "Please come inside to pay at the counter. Or pay now instead."
    );
    expect(counterSpotRefusal(settings, null, true)).toMatch(/allow location.*pay now instead/);
    expect(counterSpotRefusal(settings, null, false)).not.toMatch(/pay now/);
  });
});

describe("spotCheckLog", () => {
  it("says how far outside and how sure the phone was, without coordinates", () => {
    const line = spotCheckLog(
      { venue_areas: [second] },
      { lat: 25.469025 + 20 / 111_195, lng: 81.82705, accuracy: 8.4 }
    );
    expect(line).toBe("pay at counter location check: too-far, 20 m outside the drawn areas, phone accuracy 8 m");
    expect(line).not.toMatch(/25\.4|81\.8/);
    expect(spotCheckLog(settings, { ...middle, accuracy: 5 })).toMatch(/^pay at counter location check: inside, 0 m/);
    expect(spotCheckLog(settings, null)).toBe("pay at counter location check: no-location");
  });
});
