/*
 * CountriesNow API module
 * Loads countries and provides city, population, and currency data.
 * It also powers the country/city search fields and the country information card.
 * Uses the CountriesNow REST API directly through the Fetch API.
 */

window.CityLens = window.CityLens || {};

(function () {
  // CountriesNow base endpoint: supplies countries, cities, population, and currency data.
  const BASE = "https://countriesnow.space/api/v0.1/countries";
  const cache = { countries: null, cities: {}, currency: {}, population: {} };
  let currentCities = [];

  const $ = (id) => document.getElementById(id);

  function setStatus(message) {
    const el = $("status-message");
    if (el) el.textContent = message || "";
  }

  function esc(value) {
    const d = document.createElement("div");
    d.textContent = String(value);
    return d.innerHTML;
  }

  /* ---------- API calls ---------- */

  // API: GET /countries/iso.
  // Returns country names and ISO codes for the country dropdown.
  async function getCountries() {
    if (cache.countries) return cache.countries;
    const res = await fetch(`${BASE}/iso`);
    if (!res.ok) throw new Error(`CountriesNow HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.msg || "CountriesNow error");
    cache.countries = json.data.slice().sort((a, b) => a.name.localeCompare(b.name));
    return cache.countries;
  }

  // POST helper: CountriesNow returns { error, msg, data }
  async function post(path, body) {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`CountriesNow HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.msg || "CountriesNow error");
    return json.data;
  }

  // API: POST /countries/cities.
  // Returns the available cities for a selected country.
  async function getCities(country) {
    if (cache.cities[country]) return cache.cities[country];
    const data = await post("/cities", { country });
    cache.cities[country] = data;
    return data;
  }

  // API: POST /countries/currency.
  // Returns the country's currency code for the exchange-rate converter.
  async function getCurrency(country) {
    if (cache.currency[country]) return cache.currency[country];
    const data = await post("/currency", { country });
    cache.currency[country] = data.currency;
    return data.currency;
  }

  // API: POST /countries/population.
  // Returns the latest available country population year and value.
  async function getPopulation(country) {
    if (cache.population[country]) return cache.population[country];
    const data = await post("/population", { country });
    const counts = data.populationCounts || [];
    const latest = counts.length ? counts[counts.length - 1] : null;
    const result = latest ? { year: latest.year, value: latest.value } : null;
    cache.population[country] = result;
    return result;
  }

  /* ---------- UI: country + city search fields ---------- */

  // Finds the country whose name matches the typed text (case-insensitive), or null.
  function findCountry(text) {
    const q = (text || "").trim().toLowerCase();
    if (!q || !cache.countries) return null;
    return cache.countries.find((c) => c.name.toLowerCase() === q) || null;
  }

  // Fills a <datalist> with up to `limit` names containing the typed text
  // (names that start with it come first).
  function fillList(listId, names, text, limit) {
    const list = $(listId);
    if (!list) return;
    const q = (text || "").trim().toLowerCase();
    const matches = names
      .filter((n) => !q || n.toLowerCase().includes(q))
      .sort((a, b) => {
        const sa = a.toLowerCase().startsWith(q) ? 0 : 1;
        const sb = b.toLowerCase().startsWith(q) ? 0 : 1;
        return sa - sb || a.localeCompare(b);
      })
      .slice(0, limit);
    list.innerHTML = "";
    matches.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      list.appendChild(opt);
    });
  }

  let lastCountry = "";

  async function onCountryInput() {
    const countryInput = $("country-input");
    fillList("country-list", (cache.countries || []).map((c) => c.name), countryInput.value, 15);

    const match = findCountry(countryInput.value);
    const name = match ? match.name : "";
    if (name === lastCountry) return;
    lastCountry = name;

    // Country changed: reset the city field and its suggestions.
    currentCities = [];
    $("city-input").value = "";
    fillList("city-list", [], "", 0);
    if (!match) return;

    setStatus("Loading cities...");
    try {
      const cities = await getCities(match.name);
      if (lastCountry !== match.name) return; // user switched country meanwhile
      currentCities = cities;
      fillList("city-list", currentCities, "", 15);
      setStatus("");
    } catch (err) {
      // City list missing for this country: the user can still type a city name.
      setStatus(`No city list for ${match.name}. Type a city name instead.`);
    }
  }

  function onCityInput() {
    fillList("city-list", currentCities, $("city-input").value, 15);
  }

  async function initCountrySelector() {
    const countryInput = $("country-input");
    const cityInput = $("city-input");
    if (!countryInput || !cityInput) return;

    countryInput.placeholder = "Loading countries...";
    try {
      await getCountries();
      countryInput.placeholder = "Type a country...";
      fillList("country-list", cache.countries.map((c) => c.name), "", 15);
    } catch (err) {
      countryInput.placeholder = "Could not load countries";
      setStatus("Could not load the country list. Check your connection and reload.");
    }

    countryInput.addEventListener("input", onCountryInput);
    cityInput.addEventListener("input", onCityInput);
  }

  /* ---------- UI: country info card (reacts to the shared event) ---------- */

  function renderCountryInfo(d) {
    const box = $("country-info");
    if (!box) return;
    const pop = d.countryPopulation
      ? `${d.countryPopulation.value.toLocaleString()} (${esc(d.countryPopulation.year)})`
      : "Not available";
    const cityPop = d.cityPopulation ? d.cityPopulation.toLocaleString() : "Not available";
    box.hidden = false;
    box.innerHTML = `
      <h2>${esc(d.city)}, ${esc(d.country)}</h2>
      <dl>
        <dt>Country population</dt><dd>${pop}</dd>
        <dt>City population</dt><dd>${cityPop}</dd>
        <dt>Currency</dt><dd>${esc(d.currency || "Not available")}</dd>
        <dt>Time zone</dt><dd>${esc(d.timezone || "Not available")}</dd>
        <dt>Coordinates</dt><dd>${d.latitude.toFixed(4)}, ${d.longitude.toFixed(4)}</dd>
      </dl>`;
  }

  document.addEventListener("citylens:location", (e) => renderCountryInfo(e.detail));
  document.addEventListener("DOMContentLoaded", initCountrySelector);

  window.CityLens.setStatus = setStatus;
  window.CityLens.countries = { getCountries, getCities, getCurrency, getPopulation, findCountry };
})();
