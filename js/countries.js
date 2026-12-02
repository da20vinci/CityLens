/*
 * CountriesNow API module
 * Loads countries and provides city, population, and currency data.
 * It also builds the country/city selectors and the country information card.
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

  /* ---------- UI: country dropdown + city autocomplete ---------- */

  function fillCityList() {
    const select = $("city-input");
    if (!select) return;
    select.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = currentCities.length ? "Select a city" : "No cities available";
    select.appendChild(placeholder);

    currentCities.slice().sort((a, b) => a.localeCompare(b)).slice(0, 10).forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    });
  }

  async function onCountryChange() {
    const select = $("country-select");
    const input = $("city-input");
    const country = select.selectedOptions[0] ? select.selectedOptions[0].textContent : "";
    currentCities = [];
    input.value = "";
    fillCityList("");
    if (!select.value) return;

    setStatus("Loading cities...");
    try {
      currentCities = await getCities(country);
      fillCityList("");
      setStatus("");
    } catch (err) {
      // City list missing for this country: the user can still type a city name.
      setStatus(`No city list for ${country}. Type a city name instead.`);
    }
  }

  async function initCountrySelector() {
    const select = $("country-select");
    const input = $("city-input");
    if (!select || !input) return;

    select.innerHTML = "";
    const loading = document.createElement("option");
    loading.value = "";
    loading.textContent = "Loading countries...";
    select.appendChild(loading);

    try {
      const countries = await getCountries();
      select.innerHTML = "";
      const first = document.createElement("option");
      first.value = "";
      first.textContent = "Select a country";
      select.appendChild(first);
      countries.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.Iso2; // country code, used by geocoding
        opt.textContent = c.name; // country name, used by CountriesNow
        select.appendChild(opt);
      });
    } catch (err) {
      loading.textContent = "Could not load countries";
      setStatus("Could not load the country list. Check your connection and reload.");
    }

    select.addEventListener("change", onCountryChange);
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
  window.CityLens.countries = { getCountries, getCities, getCurrency, getPopulation };
})();
