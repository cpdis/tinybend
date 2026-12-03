// Ported from Tiny Perth (cpdis/tinyperth site/life/planetypes.js) for Tiny Bend's cars, buses and planes, 2026-12-03.
// What kind of aircraft a live plane is, from what the feed says about it.
//
// adsb.lol passes on two things a plane's transponder or a registry knows: `t`, its ICAO type
// designator (B738 is a Boeing 737-800, PA44 a Piper Seminole), and `category`, the broad class
// the transponder itself broadcasts (A3 is a large plane, A7 a helicopter, C2 an airport tug).
// The type says the most, so it is tried first; the category is the fallback when the type is
// missing or isn't in the table.
//
// The table is the types seen at Perth Airport and Jandakot, and the ones that visit: airliners,
// regional and charter planes, the flying schools' singles and twins, the medical and police
// helicopters, and a few military types. Each has its overall length and wingspan in metres
// (for a helicopter, its length with the rotors turning and the main rotor's diameter), from the
// makers' published figures. Names are the maker and model only, never an airline's.
//
// `family` is the shape it is drawn as (site/life/aircraft.js). "surface" and "obstacle" are
// things with transponders that don't fly (tugs, fire trucks, towers), and are not drawn.
// No imports and no drawing, so a tap card or a test can use it on its own.

/** The shapes planes are drawn as, with a short description of each. */
export const FAMILIES = {
  narrowbody: "Single-aisle jet airliner, engines under the wings",
  widebody: "Twin-aisle jet airliner, two engines",
  widebody4: "Twin-aisle jet airliner, four engines",
  rearjet: "Jet with its engines on the tail",
  turboprop: "High-wing twin turboprop",
  turbolow: "Low-wing twin turboprop",
  turbosingle: "Single-engined turboprop",
  singlehigh: "Single-engined light aircraft, high wing",
  singlelow: "Single-engined light aircraft, low wing",
  twin: "Twin-engined light aircraft",
  helicopter: "Helicopter",
  fastjet: "Military jet",
  glider: "Glider",
  balloon: "Balloon",
  surface: "Vehicle on the ground",
  obstacle: "Fixed obstacle",
};

// [family, name, length m, span m] by ICAO type designator.
const TYPES = {
  // Single-aisle jets.
  B737: ["narrowbody", "Boeing 737-700", 33.6, 35.8],
  B738: ["narrowbody", "Boeing 737-800", 39.5, 35.8],
  B739: ["narrowbody", "Boeing 737-900", 42.1, 35.8],
  B37M: ["narrowbody", "Boeing 737 MAX 7", 35.6, 35.9],
  B38M: ["narrowbody", "Boeing 737 MAX 8", 39.5, 35.9],
  B39M: ["narrowbody", "Boeing 737 MAX 9", 42.2, 35.9],
  P8: ["narrowbody", "Boeing P-8 Poseidon", 39.5, 37.6],
  A319: ["narrowbody", "Airbus A319", 33.8, 35.8],
  A320: ["narrowbody", "Airbus A320", 37.6, 35.8],
  A20N: ["narrowbody", "Airbus A320neo", 37.6, 35.8],
  A321: ["narrowbody", "Airbus A321", 44.5, 35.8],
  A21N: ["narrowbody", "Airbus A321neo", 44.5, 35.8],
  BCS3: ["narrowbody", "Airbus A220-300", 38.7, 35.1],
  E170: ["narrowbody", "Embraer 170", 29.9, 26.0],
  E75L: ["narrowbody", "Embraer 175", 31.7, 26.0],
  E75S: ["narrowbody", "Embraer 175", 31.7, 26.0],
  E190: ["narrowbody", "Embraer 190", 36.2, 28.7],
  E195: ["narrowbody", "Embraer 195", 38.7, 28.7],
  // Added for Bend: SkyWest's regional jets at Redmond.
  CRJ2: ["rearjet", "Bombardier CRJ200", 26.8, 21.2],
  CRJ7: ["rearjet", "Bombardier CRJ700", 32.5, 23.2],
  CRJ9: ["rearjet", "Bombardier CRJ900", 36.4, 24.9],
  E290: ["narrowbody", "Embraer 190-E2", 36.2, 33.7],
  E295: ["narrowbody", "Embraer 195-E2", 41.5, 35.1],
  B752: ["narrowbody", "Boeing 757-200", 47.3, 38.1],
  B753: ["narrowbody", "Boeing 757-300", 54.4, 38.1],
  // Twin-aisle jets.
  B788: ["widebody", "Boeing 787-8", 56.7, 60.1],
  B789: ["widebody", "Boeing 787-9", 62.8, 60.1],
  B78X: ["widebody", "Boeing 787-10", 68.3, 60.1],
  B762: ["widebody", "Boeing 767-200", 48.5, 47.6],
  B763: ["widebody", "Boeing 767-300", 54.9, 47.6],
  B764: ["widebody", "Boeing 767-400", 61.4, 51.9],
  B772: ["widebody", "Boeing 777-200", 63.7, 60.9],
  B77L: ["widebody", "Boeing 777-200LR", 63.7, 64.8],
  B773: ["widebody", "Boeing 777-300", 73.9, 60.9],
  B77W: ["widebody", "Boeing 777-300ER", 73.9, 64.8],
  A306: ["widebody", "Airbus A300-600", 54.1, 44.8],
  A332: ["widebody", "Airbus A330-200", 58.8, 60.3],
  A333: ["widebody", "Airbus A330-300", 63.7, 60.3],
  A338: ["widebody", "Airbus A330-800", 58.8, 64.0],
  A339: ["widebody", "Airbus A330-900", 63.7, 64.0],
  A359: ["widebody", "Airbus A350-900", 66.8, 64.8],
  A35K: ["widebody", "Airbus A350-1000", 73.8, 64.8],
  A388: ["widebody4", "Airbus A380", 72.7, 79.8],
  B744: ["widebody4", "Boeing 747-400", 70.7, 64.4],
  B748: ["widebody4", "Boeing 747-8", 76.3, 68.4],
  A343: ["widebody4", "Airbus A340-300", 63.7, 60.3],
  A346: ["widebody4", "Airbus A340-600", 75.4, 63.5],
  C17: ["widebody4", "Boeing C-17 Globemaster III", 53.0, 51.8],
  // Jets with their engines on the tail: the Fokkers, and business jets.
  F100: ["rearjet", "Fokker 100", 35.5, 28.1],
  F70: ["rearjet", "Fokker 70", 30.9, 28.1],
  PC24: ["rearjet", "Pilatus PC-24", 16.9, 17.0],
  E55P: ["rearjet", "Embraer Phenom 300", 15.6, 16.2],
  E35L: ["rearjet", "Embraer Legacy 600", 26.3, 21.2],
  C25B: ["rearjet", "Cessna Citation CJ3", 15.6, 16.3],
  C56X: ["rearjet", "Cessna Citation Excel", 15.8, 17.2],
  C68A: ["rearjet", "Cessna Citation Latitude", 19.0, 22.1],
  LJ45: ["rearjet", "Learjet 45", 17.7, 14.6],
  CL35: ["rearjet", "Bombardier Challenger 350", 20.9, 21.0],
  CL60: ["rearjet", "Bombardier Challenger 604", 20.9, 19.6],
  GLEX: ["rearjet", "Bombardier Global Express", 30.3, 28.7],
  GLF6: ["rearjet", "Gulfstream G650", 30.4, 30.4],
  // High-wing twin turboprops.
  DH8A: ["turboprop", "De Havilland Canada Dash 8-100", 22.3, 25.9],
  DH8B: ["turboprop", "De Havilland Canada Dash 8-200", 22.3, 25.9],
  DH8C: ["turboprop", "De Havilland Canada Dash 8-300", 25.7, 27.4],
  DH8D: ["turboprop", "De Havilland Canada Dash 8-400", 32.8, 28.4],
  AT43: ["turboprop", "ATR 42", 22.7, 24.6],
  AT45: ["turboprop", "ATR 42-500", 22.7, 24.6],
  AT46: ["turboprop", "ATR 42-600", 22.7, 24.6],
  AT72: ["turboprop", "ATR 72", 27.2, 27.1],
  AT75: ["turboprop", "ATR 72-500", 27.2, 27.1],
  AT76: ["turboprop", "ATR 72-600", 27.2, 27.1],
  DHC6: ["turboprop", "De Havilland Canada Twin Otter", 15.8, 19.8],
  C130: ["turboprop", "Lockheed C-130 Hercules", 29.8, 40.4],
  C30J: ["turboprop", "Lockheed Martin C-130J-30 Hercules", 34.4, 40.4],
  // Low-wing twin turboprops.
  B190: ["turbolow", "Beechcraft 1900D", 17.6, 17.7],
  BE9L: ["turbolow", "Beechcraft King Air 90", 10.8, 15.3],
  BE20: ["turbolow", "Beechcraft King Air 200", 13.3, 16.6],
  B350: ["turbolow", "Beechcraft King Air 350", 14.2, 17.7],
  SF34: ["turbolow", "Saab 340", 19.7, 21.4],
  E120: ["turbolow", "Embraer EMB 120 Brasilia", 20.0, 19.8],
  SW4: ["turbolow", "Fairchild Metro", 18.1, 17.4],
  JS32: ["turbolow", "BAe Jetstream 32", 14.4, 15.9],
  C441: ["turbolow", "Cessna Conquest II", 11.9, 15.0],
  // Single-engined turboprops.
  PC12: ["turbosingle", "Pilatus PC-12", 14.4, 16.3],
  PC21: ["turbosingle", "Pilatus PC-21", 11.2, 9.1],
  TBM9: ["turbosingle", "Daher TBM 900", 10.7, 12.8],
  AT8T: ["turbosingle", "Air Tractor AT-802", 11.0, 18.0],
  // The Caravan is a turboprop, but it is built like a big Cessna 182 (a high wing on struts),
  // so that is how it is drawn.
  C208: ["singlehigh", "Cessna 208 Caravan", 12.7, 15.9],
  // Single-engined light aircraft, high wing.
  C152: ["singlehigh", "Cessna 152", 7.3, 10.1],
  C172: ["singlehigh", "Cessna 172 Skyhawk", 8.3, 11.0],
  C182: ["singlehigh", "Cessna 182 Skylane", 8.8, 11.0],
  C206: ["singlehigh", "Cessna 206 Stationair", 8.6, 11.0],
  C210: ["singlehigh", "Cessna 210 Centurion", 8.6, 11.2],
  GA8: ["singlehigh", "GippsAero GA8 Airvan", 8.9, 12.4],
  // Single-engined light aircraft, low wing. PA28 is how the family is often written; the
  // ICAO designators are P28A (Cherokee, Warrior, Archer) and P28R (Arrow).
  PA28: ["singlelow", "Piper PA-28 Cherokee", 7.3, 10.7],
  P28A: ["singlelow", "Piper PA-28 Cherokee", 7.3, 10.7],
  P28R: ["singlelow", "Piper PA-28R Arrow", 7.5, 10.8],
  PA32: ["singlelow", "Piper PA-32 Saratoga", 8.4, 11.0],
  SR20: ["singlelow", "Cirrus SR20", 7.9, 11.7],
  SR22: ["singlelow", "Cirrus SR22", 7.9, 11.7],
  DA40: ["singlelow", "Diamond DA40", 8.1, 11.9],
  COL3: ["singlelow", "Cessna 350 Corvalis", 7.7, 10.9],
  COL4: ["singlelow", "Cessna 400 Corvalis", 7.7, 10.9],
  BE36: ["singlelow", "Beechcraft Bonanza", 8.4, 10.2],
  M20P: ["singlelow", "Mooney M20", 7.5, 11.0],
  // Twin-engined light aircraft.
  PA34: ["twin", "Piper PA-34 Seneca", 8.7, 11.9],
  PA44: ["twin", "Piper PA-44 Seminole", 8.4, 11.8],
  PA31: ["twin", "Piper PA-31 Navajo Chieftain", 10.6, 12.4],
  BE76: ["twin", "Beechcraft Duchess", 8.9, 11.6],
  BE58: ["twin", "Beechcraft Baron", 9.1, 11.5],
  C310: ["twin", "Cessna 310", 9.7, 11.3],
  C404: ["twin", "Cessna 404 Titan", 12.0, 14.1],
  DA42: ["twin", "Diamond DA42 Twin Star", 8.6, 13.4],
  DA62: ["twin", "Diamond DA62", 9.2, 14.6],
  // Helicopters: length with the rotors turning, and the main rotor's diameter.
  R22: ["helicopter", "Robinson R22", 8.8, 7.7],
  R44: ["helicopter", "Robinson R44", 11.7, 10.1],
  R66: ["helicopter", "Robinson R66", 11.8, 10.1],
  B06: ["helicopter", "Bell 206 JetRanger", 11.9, 10.2],
  B407: ["helicopter", "Bell 407", 12.7, 10.7],
  B429: ["helicopter", "Bell 429", 12.7, 11.0],
  B412: ["helicopter", "Bell 412", 17.1, 14.0],
  AS50: ["helicopter", "Airbus H125 Squirrel", 12.9, 10.7],
  AS55: ["helicopter", "Airbus AS355 Twin Squirrel", 12.9, 10.7],
  EC30: ["helicopter", "Airbus H130", 12.6, 10.7],
  EC35: ["helicopter", "Airbus H135", 12.2, 10.2],
  EC45: ["helicopter", "Airbus H145", 13.0, 11.0],
  A109: ["helicopter", "Leonardo AW109", 13.0, 11.0],
  A169: ["helicopter", "Leonardo AW169", 14.6, 12.1],
  A139: ["helicopter", "Leonardo AW139", 16.7, 13.8],
  AW139: ["helicopter", "Leonardo AW139", 16.7, 13.8],
  A189: ["helicopter", "Leonardo AW189", 17.6, 14.6],
  S76: ["helicopter", "Sikorsky S-76", 16.0, 13.4],
  S92: ["helicopter", "Sikorsky S-92", 20.9, 17.2],
  H60: ["helicopter", "Sikorsky S-70 Black Hawk", 19.8, 16.4],
  // Military jets.
  HAWK: ["fastjet", "BAE Systems Hawk", 12.4, 9.9],
  F35: ["fastjet", "Lockheed Martin F-35", 15.7, 10.7],
  F18S: ["fastjet", "Boeing F/A-18F Super Hornet", 18.3, 13.6],
  // Unpowered and lighter than air.
  GLID: ["glider", "Glider", 7.0, 15.0],
  BALL: ["balloon", "Hot-air balloon", 18.0, 18.0],
};

// What a transponder's category alone says, when the type doesn't.
const CATEGORIES = {
  A1: ["singlehigh", "Light aircraft", 8.3, 11.0],
  A2: ["turbolow", "Small twin or turboprop", 17.6, 17.7],
  A3: ["narrowbody", "Airliner", 39.5, 35.8],
  A4: ["narrowbody", "Large airliner", 47.3, 38.1],
  A5: ["widebody", "Wide-body airliner", 63.7, 60.3],
  A6: ["fastjet", "Fast jet", 15.0, 11.0],
  A7: ["helicopter", "Helicopter", 12.2, 10.2],
  B1: ["glider", "Glider", 7.0, 15.0],
  B2: ["balloon", "Balloon", 18.0, 18.0],
  B4: ["singlelow", "Ultralight", 6.0, 9.5],
  C1: ["surface", "Emergency vehicle", 8.0, 2.5],
  C2: ["surface", "Service vehicle", 6.0, 2.5],
  C3: ["obstacle", "Obstacle", 1.0, 1.0],
  C4: ["obstacle", "Obstacle", 1.0, 1.0],
  C5: ["obstacle", "Obstacle", 1.0, 1.0],
};

// Each entry is made into its object once, so a lookup hands back the same object every time.
const made = (table) => Object.fromEntries(Object.entries(table).map(([key, [family, name, lengthM, spanM]]) => [key, Object.freeze({ family, name, lengthM, spanM })]));
const BY_TYPE = made(TYPES), BY_CATEGORY = made(CATEGORIES);
const own = (table, key) => (typeof key === "string" && Object.hasOwn(table, key) ? table[key] : null);

/**
 * What kind of aircraft a plane is: { family, name, lengthM, spanM }, or null when neither the
 * type nor the category says (A0, B0 and the like mean "no information").
 */
export function planeType(t, category) {
  const type = typeof t === "string" ? t.trim().toUpperCase() : "";
  const cat = typeof category === "string" ? category.trim().toUpperCase() : "";
  return own(BY_TYPE, type) ?? own(BY_CATEGORY, cat);
}

/** Every type designator in the table, for tests and the contact sheet. */
export const TYPE_CODES = Object.keys(TYPES);
