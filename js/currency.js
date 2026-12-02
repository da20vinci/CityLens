/*
 * Exchange Rate and Currency Converter module
 * Retrieves exchange rates for USD and converts entered USD amounts into the destination currency.
 * Uses the ExchangeRate-API REST API directly through the Fetch API.
 */

window.CityLens = window.CityLens || {};

(function () {
  // API: ExchangeRate-API latest-rates endpoint.
  // Retrieves USD-based currency rates used for display and conversion.
  const URL_LATEST = "https://open.er-api.com/v6/latest/USD";
  let ratesCache = null;
  let current = { currency: null, rate: null };

  const $ = (id) => document.getElementById(id);

  async function getRates() {
    if (ratesCache) return ratesCache;
    const res = await fetch(URL_LATEST);
    if (!res.ok) throw new Error(`ExchangeRate HTTP ${res.status}`);
    const json = await res.json();
    if (json.result !== "success") throw new Error("ExchangeRate API returned an error");
    ratesCache = json.rates;
    return ratesCache;
  }

  // Returns the rate for 1 USD, or null if the currency code is not supported.
  async function getRate(code) {
    if (!code) return null;
    const rates = await getRates();
    return typeof rates[code] === "number" ? rates[code] : null;
  }

  function format(amount, code) {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(amount);
    } catch (err) {
      return `${amount.toFixed(2)} ${code}`;
    }
  }

  function update() {
    const rateEl = $("currency-rate");
    const resultEl = $("currency-result");
    const amountEl = $("currency-amount");
    if (!rateEl || !resultEl || !amountEl) return;

    if (!current.currency || current.rate === null) {
      rateEl.textContent = current.currency
        ? `No exchange rate available for ${current.currency}.`
        : "Currency not available for this country.";
      resultEl.textContent = "";
      return;
    }

    rateEl.textContent = `1 USD = ${current.rate.toLocaleString(undefined, {
      maximumFractionDigits: 4,
    })} ${current.currency}`;

    const amount = parseFloat(amountEl.value);
    resultEl.textContent =
      Number.isFinite(amount) && amount >= 0
        ? `${format(amount, "USD")} = ${format(amount * current.rate, current.currency)}`
        : "Enter an amount in USD.";
  }

  document.addEventListener("citylens:location", (e) => {
    current = { currency: e.detail.currency, rate: e.detail.rate };
    const section = $("currency-section");
    if (section) section.hidden = false;
    update();
  });

  document.addEventListener("DOMContentLoaded", () => {
    const amountEl = $("currency-amount");
    if (amountEl) amountEl.addEventListener("input", update);
  });

  window.CityLens.currency = { getRate };
})();
