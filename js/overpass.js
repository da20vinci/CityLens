/*
 * Overpass API module
 * Finds facilities (hotels, cinemas, libraries, airports) around a point using
 * OpenStreetMap's Overpass API, then sorts them by distance (Haversine).
 *
 * Browser: exposes window.CityLens.overpass = { FACILITIES, findFacilities, distanceMeters }.
 * Node 18+: `node overpass.js` runs the original console demo for all facilities.
 */

(function () {
  // Default search point (used by the Node demo).
  const DEFAULT_LAT = 31.8996;   // {{latitude}}
  const DEFAULT_LON = 35.2042;   // {{longitude}}
  const DEFAULT_RADIUS = 5000;   // {{city_radius}} in meters
  const DELAY_MS = 3000;         // wait between facility requests (Node demo)

  const FACILITIES = [
    { key: "hotels",    label: "Hotels",    tag: '["tourism"="hotel"]' },
    { key: "cinemas",   label: "Cinemas",   tag: '["amenity"="cinema"]' },
    { key: "libraries", label: "Libraries", tag: '["amenity"="library"]' },
    { key: "airports",  label: "Airports",  tag: '["aeroway"="aerodrome"]' },
  ];

  // Mirrors are tried in order if one fails.
  // A page can override them before loading this file:
  //   window.CityLens = { overpassConfig: { urls: ["https://..."] } };
  const DEFAULT_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];
  const configured = typeof window !== "undefined" && window.CityLens?.overpassConfig?.urls;
  const OVERPASS_URLS = Array.isArray(configured) && configured.length ? configured : DEFAULT_URLS;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // --- distance in meters between two lat/lon points (Haversine) ---
  function distanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000; // Earth radius in meters
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function buildQuery(tag, radius, lat, lon) {
    return `[out:json][timeout:25];
nwr${tag}(around:${radius},${lat},${lon});
out center 20;`;
  }

  // --- 1) call Overpass (tries each mirror; onMirror(url, index) reports progress) ---
  async function fetchOverpass(query, onMirror) {
    let lastError;
    for (let i = 0; i < OVERPASS_URLS.length; i++) {
      const url = OVERPASS_URLS[i];
      if (onMirror) onMirror(url, i);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(query),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
        return await res.json();
      } catch (e) {
        lastError = e;
        console.warn(`  ${url} failed: ${e.message}`);
      }
    }
    throw lastError;
  }

  // --- 2) then do the distance stuff: returns [{ name, distance, lat, lon }] nearest first ---
  async function findFacilities(facility, lat, lon, radius, onMirror) {
    const data = await fetchOverpass(buildQuery(facility.tag, radius, lat, lon), onMirror);
    return data.elements
      .map((el) => {
        const pLat = el.lat ?? el.center?.lat;   // node -> lat/lon ; way/relation -> center
        const pLon = el.lon ?? el.center?.lon;
        if (pLat == null || pLon == null) return null;
        return {
          name: el.tags?.["name:en"] ?? el.tags?.name ?? "Unnamed",
          distance: distanceMeters(lat, lon, pLat, pLon),
          lat: pLat,
          lon: pLon,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distance - b.distance);
  }

  const api = { FACILITIES, OVERPASS_URLS, DELAY_MS, findFacilities, distanceMeters, sleep };

  if (typeof window !== "undefined") {
    window.CityLens = window.CityLens || {};
    window.CityLens.overpass = api;
    return;
  }

  // ---------- Node demo: same output as before ----------
  async function main() {
    for (let i = 0; i < FACILITIES.length; i++) {
      const facility = FACILITIES[i];
      console.log(`\n=== ${facility.label} ===`);
      const results = await findFacilities(facility, DEFAULT_LAT, DEFAULT_LON, DEFAULT_RADIUS);
      console.log(`Found ${results.length} results:`);
      for (const f of results) {
        console.log(String(f.distance).padStart(5) + " m  -  " + f.name);
      }
      if (i < FACILITIES.length - 1) {
        console.log(`\nWaiting ${DELAY_MS / 1000} seconds...`);
        await sleep(DELAY_MS);
      }
    }
  }

  main().catch((e) => console.error("Lookup failed:", e.message, "\ncause:", e.cause ?? "(none)"));
})();
