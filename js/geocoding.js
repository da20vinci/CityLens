/*
 * Open-Meteo Geocoding module
 * Converts a selected city and country code into coordinates, time zone, and population.
 * Uses the Open-Meteo geocoding REST API directly through the Fetch API.
 */

window.CityLens = window.CityLens || {};

(function () {
  // API: Open-Meteo geocoding search endpoint.
  // Converts a city name and ISO country code into map coordinates and location details.
  const URL_BASE = "https://geocoding-api.open-meteo.com/v1/search";

  // Searches up to 10 matches and returns one city's name, coordinates, time zone, and population.
  async function geocodeCity(city, countryCode) {
    const params = new URLSearchParams({
      name: city,
      countryCode: countryCode,
      count: "10",
    });
    const res = await fetch(`${URL_BASE}?${params}`);
    if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
    const json = await res.json();

    // No match: the API returns only { generationtime_ms } with no "results".
    if (!json.results || json.results.length === 0) return null;

    // Results can include mountains, heliports, etc. Cities and towns have feature_code PPL*.
    const place =
      json.results.find((r) => (r.feature_code || "").startsWith("PPL")) || json.results[0];

    return {
      name: place.name,
      admin1: place.admin1 || null,
      latitude: place.latitude,
      longitude: place.longitude,
      timezone: place.timezone || null,
      population: place.population || null, // missing for small places
    };
  }

  window.CityLens.geocoding = { geocodeCity };
})();
