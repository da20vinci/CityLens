/*
 * Dashboard coordination module
 * Handles Explore-button and Enter-key interactions, validates selections, and connects
 * the geocoding, countries, population, and exchange-rate modules into one location result.
 * It dispatches the citylens:location event for the information and currency sections.
 */

window.CityLens = window.CityLens || {};

(function () {
  const $ = (id) => document.getElementById(id);

  async function explore() {
    const select = $("country-select");
    const countryCode = select.value;
    const country = select.selectedOptions[0] ? select.selectedOptions[0].textContent : "";
    const city = $("city-input").value.trim();

    if (!countryCode || !city) {
      CityLens.setStatus("Choose a country and enter a city.");
      return;
    }

    const btn = $("explore-btn");
    btn.disabled = true;
    CityLens.setStatus(`Looking up ${city}...`);

    try {
      // Open-Meteo API step: convert the selected city name into coordinates and location details.
      const place = await CityLens.geocoding.geocodeCity(city, countryCode);
      if (!place) {
        CityLens.setStatus(
          `Could not find "${city}" in ${country}. Try another spelling or a larger nearby city.`
        );
        return;
      }

      // CountriesNow API step: retrieve currency and population in parallel; failures do not block the dashboard.
      const [currency, countryPopulation] = await Promise.all([
        CityLens.countries.getCurrency(country).catch(() => null),
        CityLens.countries.getPopulation(country).catch(() => null),
      ]);

      // ExchangeRate-API step: use the detected currency code to obtain a USD conversion rate.
      const rate = currency ? await CityLens.currency.getRate(currency).catch(() => null) : null;

      const detail = {
        country,
        countryCode,
        city: place.name,
        currency,
        rate,
        latitude: place.latitude,
        longitude: place.longitude,
        timezone: place.timezone,
        cityPopulation: place.population,
        countryPopulation, // { year, value } or null
      };

      CityLens.setStatus("");
      document.dispatchEvent(new CustomEvent("citylens:location", { detail }));
    } catch (err) {
      CityLens.setStatus(`Something went wrong: ${err.message}`);
    } finally {
      btn.disabled = false;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const btn = $("explore-btn");
    if (btn) btn.addEventListener("click", explore);
    const input = $("city-input");
    if (input) input.addEventListener("keydown", (e) => { if (e.key === "Enter") explore(); });
  });
})();
