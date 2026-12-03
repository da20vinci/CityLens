// weather.js - Student 2: Weather & Time Zone (Open-Meteo Forecast API)
// Accuracy features ported from the Flutter Weather_App:
//   - "feels like" temperature, sunrise/sunset
//   - day/night aware icons (is_day), hourly forecast in the city's local time
//   - daily precipitation in the 5-day forecast
//   - 10 s request timeout with up to 2 retries on network errors
// Entry point for the dashboard: loadWeather(lat, lon, cityName)

const WEATHER_API_URL = "https://api.open-meteo.com/v1/forecast";
const FORECAST_DAYS = 5;

// WMO weather codes returned by Open-Meteo -> [description, icon]
const WEATHER_CODES = {
  0: ["Clear sky", "☀️"],
  1: ["Mainly clear", "🌤️"],
  2: ["Partly cloudy", "⛅"],
  3: ["Overcast", "☁️"],
  45: ["Fog", "🌫️"],
  48: ["Rime fog", "🌫️"],
  51: ["Light drizzle", "🌦️"],
  53: ["Drizzle", "🌦️"],
  55: ["Heavy drizzle", "🌦️"],
  56: ["Light freezing drizzle", "🌧️"],
  57: ["Heavy freezing drizzle", "🌧️"],
  61: ["Light rain", "🌧️"],
  63: ["Rain", "🌧️"],
  65: ["Heavy rain", "🌧️"],
  66: ["Light freezing rain", "🌧️"],
  67: ["Heavy freezing rain", "🌧️"],
  71: ["Light snow", "🌨️"],
  73: ["Snow", "🌨️"],
  75: ["Heavy snow", "❄️"],
  77: ["Snow grains", "❄️"],
  80: ["Light showers", "🌦️"],
  81: ["Showers", "🌧️"],
  82: ["Violent showers", "⛈️"],
  85: ["Light snow showers", "🌨️"],
  86: ["Heavy snow showers", "🌨️"],
  95: ["Thunderstorm", "⛈️"],
  96: ["Thunderstorm with hail", "⛈️"],
  99: ["Severe thunderstorm with hail", "⛈️"],
};

let currentUnit = "celsius"; // "celsius" or "fahrenheit"
let lastLocation = null; // { lat, lon, cityName }
let clockInterval = null;
let latestRequest = 0; // ignores outdated responses when the city changes quickly
let refreshInterval = null;
const REFRESH_MS = 15 * 60 * 1000; // Open-Meteo updates "current" values every 15 minutes
const REQUEST_TIMEOUT_MS = 10000;  // same as the Flutter app (Dio connect/receive timeout)
const MAX_RETRIES = 2;             // retry transient network errors, as the Flutter app does
const HOURLY_HOURS = 12;

// fetch() with a timeout; retries only network errors/timeouts (not HTTP errors).
async function fetchWithRetry(url, options = {}, attempt = 0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (attempt < MAX_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fetchWithRetry(url, options, attempt + 1);
    }
    throw new Error(error.name === "AbortError" ? "Connection timed out." : "No internet connection.");
  } finally {
    clearTimeout(timer);
  }
}

// ---------- API call ----------

async function getWeather(lat, lon, unit = "celsius") {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: "temperature_2m,wind_speed_10m,wind_gusts_10m,weather_code,apparent_temperature,is_day",
    hourly: "temperature_2m,weather_code,is_day",
    daily: "temperature_2m_max,temperature_2m_min,weather_code,precipitation_sum,sunrise,sunset",
    timezone: "auto",
    forecast_days: FORECAST_DAYS,
    temperature_unit: unit,
    wind_speed_unit: unit === "fahrenheit" ? "mph" : "kmh",
  });

  const response = await fetchWithRetry(`${WEATHER_API_URL}?${params}`, { cache: "no-store" });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    // Open-Meteo errors look like { "error": true, "reason": "..." }
    throw new Error(data && data.reason ? data.reason : `Request failed (${response.status})`);
  }
  if (!data?.current || !data.current_units || !data.timezone) {
    throw new Error("The forecast service returned incomplete data. Please try again.");
  }
  return data;
}

// ---------- Helpers ----------

// isDay: 1 = day, 0 = night (from Open-Meteo). Clear/partly cloudy skies get a moon at night.
function describeWeather(code, isDay = 1) {
  const [description, icon] = WEATHER_CODES[code] || ["Unknown", "❔"];
  if (isDay === 0 && code <= 2) {
    return [code === 0 ? "Clear night" : description, "🌙"];
  }
  return [description, icon];
}

// "2026-12-03T06:42" -> "06:42"
function timePart(iso) {
  return typeof iso === "string" && iso.includes("T") ? iso.split("T")[1].slice(0, 5) : "—";
}

function formatUtcOffset(seconds) {
  const sign = seconds >= 0 ? "+" : "-";
  const abs = Math.abs(seconds);
  const hours = Math.floor(abs / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  return `UTC${sign}${hours}${minutes ? ":" + String(minutes).padStart(2, "0") : ""}`;
}

function showStatus(message, type) {
  const el = document.getElementById("weather-status");
  el.textContent = message;
  el.className = "status " + (type || "");
  el.hidden = !message;
}

// Formats a measured value; shows "—" when the API has no value for it.
function formatMeasure(value, unit, { decimals = 0, min = -Infinity, max = Infinity, space = false } = {}) {
  if (!Number.isFinite(value)) return "—";
  const clamped = Math.min(max, Math.max(min, value));
  return clamped.toFixed(decimals) + (space ? " " : "") + (unit || "");
}

// ---------- Local clock ----------

function stopClock() {
  if (clockInterval) {
    clearInterval(clockInterval);
    clockInterval = null;
  }
}

function startClock(timezone) {
  stopClock();
  const clockEl = document.getElementById("local-clock");
  const dateEl = document.getElementById("local-date");

  const tick = () => {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString("en-GB", { timeZone: timezone });
    dateEl.textContent = now.toLocaleDateString("en-GB", {
      timeZone: timezone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  };

  tick();
  clockInterval = setInterval(tick, 1000);
}

// ---------- Rendering ----------

function renderWeather(data, cityName) {
  const current = data.current;
  const units = data.current_units;
  const [description, icon] = describeWeather(current.weather_code, current.is_day);

  document.getElementById("weather-city").textContent = cityName || "Selected location";
  document.getElementById("weather-description").textContent = `${icon} ${description}`;

  document.getElementById("temp-value").textContent = `${Math.round(current.temperature_2m)}${units.temperature_2m}`;
  document.getElementById("feels-like").textContent = Number.isFinite(current.apparent_temperature)
    ? `Feels like ${Math.round(current.apparent_temperature)}${units.apparent_temperature}`
    : "";
  const today = data.daily || {};
  document.getElementById("sun-value").textContent =
    `☀ ${timePart(today.sunrise?.[0])}  ☾ ${timePart(today.sunset?.[0])}`;
  document.getElementById("wind-value").textContent =
    formatMeasure(current.wind_speed_10m, units.wind_speed_10m, { decimals: 1, min: 0, space: true });
  document.getElementById("wind-gust").textContent = Number.isFinite(current.wind_gusts_10m)
    ? `Gusts up to ${formatMeasure(current.wind_gusts_10m, units.wind_gusts_10m, { decimals: 1, min: 0, space: true })}`
    : "";
  // current.time is already in the city's local time (timezone=auto).
  const updated = current.time ? current.time.split("T")[1] : "";
  document.getElementById("weather-updated").textContent = updated
    ? `Conditions for ${updated} local time · refreshes every 15 minutes`
    : "";

  document.getElementById("tz-label").textContent =
    `${data.timezone} (${formatUtcOffset(data.utc_offset_seconds)})`;

  renderHourly(data);
  renderForecast(data);
  document.getElementById("weather-content").hidden = false;
}

// Next hours starting from the current hour in the city's own time zone
// (Open-Meteo hourly times are city-local because timezone=auto).
function renderHourly({ current, hourly, hourly_units }) {
  const row = document.getElementById("hourly-row");
  row.replaceChildren();
  const times = hourly?.time || [];
  const nowHour = (current.time || "").slice(0, 13); // "YYYY-MM-DDTHH"
  let start = times.findIndex((t) => t.slice(0, 13) === nowHour);
  if (start < 0) start = 0;
  for (let i = start; i < Math.min(times.length, start + HOURLY_HOURS); i++) {
    const [condition, icon] = describeWeather(hourly.weather_code?.[i], hourly.is_day?.[i]);
    const cell = document.createElement("div");
    cell.className = "hourly-cell";
    cell.title = condition;
    const label = document.createElement("span");
    label.className = "hourly-time";
    label.textContent = i === start ? "Now" : timePart(times[i]);
    const ic = document.createElement("span");
    ic.className = "hourly-icon";
    ic.setAttribute("aria-hidden", "true");
    ic.textContent = icon;
    const temp = document.createElement("strong");
    temp.textContent = formatForecastTemp(hourly.temperature_2m?.[i], hourly_units?.temperature_2m);
    cell.append(label, ic, temp);
    row.append(cell);
  }
  if (!row.children.length) row.textContent = "Hourly forecast unavailable.";
}

function renderForecast({ current, daily, daily_units }) {
  const row = document.getElementById("forecast-row");
  row.replaceChildren();
  // Open-Meteo returns city-local calendar dates. UTC arithmetic preserves
  // those date labels across browser time zones and daylight-saving changes.
  const start = current.time?.split("T")[0] || daily?.time?.[0];
  const day = new Date(start + "T00:00:00Z");
  if (!Number.isFinite(day.getTime()) || !Array.isArray(daily?.time) || !daily.time.length) {
    row.textContent = "The five-day forecast is unavailable.";
    return;
  }

  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", timeZone: "UTC"
  });
  const template = document.getElementById("forecast-card-template");
  for (let offset = 0; offset < FORECAST_DAYS; offset++) {
    const date = day.toISOString().slice(0, 10);
    const index = daily.time.indexOf(date);
    const code = daily.weather_code?.[index];
    const [condition, icon] = WEATHER_CODES[code] || ["Condition unavailable", ""];
    const card = template.content.cloneNode(true);
    const time = card.querySelector("time");
    time.dateTime = date;
    time.textContent = dateFormat.format(day);
    card.querySelector(".forecast-icon").textContent = icon;
    card.querySelector(".forecast-condition").textContent = condition;
    card.querySelector(".forecast-high").textContent = formatForecastTemp(daily.temperature_2m_max?.[index], daily_units?.temperature_2m_max);
    card.querySelector(".forecast-low").textContent = formatForecastTemp(daily.temperature_2m_min?.[index], daily_units?.temperature_2m_min);
    const rain = daily.precipitation_sum?.[index];
    card.querySelector(".forecast-rain").textContent = Number.isFinite(rain) ? `💧 ${rain.toFixed(1)} mm` : "";
    row.append(card);
    day.setUTCDate(day.getUTCDate() + 1);
  }
}

function formatForecastTemp(value, unit) {
  return Number.isFinite(value) && unit ? Math.round(value) + unit : "—";
}

function stopRefresh() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
}

// Re-fetches the same location quietly (no flicker); keeps old values on failure.
async function refreshWeather() {
  if (!lastLocation) return;
  const requestId = latestRequest;
  try {
    const data = await getWeather(lastLocation.lat, lastLocation.lon, currentUnit);
    if (requestId !== latestRequest) return;
    renderWeather(data, lastLocation.cityName);
  } catch (error) {
    console.warn("Weather refresh failed:", error.message);
  }
}

function clearWeather() {
  stopClock();
  stopRefresh();
  document.getElementById("weather-content").hidden = true;
}

// ---------- Public function used by the dashboard ----------

async function loadWeather(lat, lon, cityName = "") {
  const requestId = ++latestRequest;
  setupWeatherSection();
  clearWeather();
  const latNum = parseCoordinate(lat);
  const lonNum = parseCoordinate(lon);

  if (!Number.isFinite(latNum) || Math.abs(latNum) > 90 || !Number.isFinite(lonNum) || Math.abs(lonNum) > 180) {
    lastLocation = null;
    showStatus("Enter a latitude from -90 to 90 and a longitude from -180 to 180.", "error");
    return;
  }

  lastLocation = { lat: latNum, lon: lonNum, cityName };
  showStatus("Loading weather...", "loading");

  try {
    const data = await getWeather(latNum, lonNum, currentUnit);
    if (requestId !== latestRequest) return; // a newer request replaced this one

    renderWeather(data, cityName);
    startClock(data.timezone);
    refreshInterval = setInterval(refreshWeather, REFRESH_MS);
    showStatus("", "");
  } catch (error) {
    if (requestId !== latestRequest) return;
    clearWeather();
    showStatus(`Could not load weather: ${error.message}`, "error");
  }
}

function parseCoordinate(value) {
  if (typeof value === "number") return value;
  return typeof value === "string" && value.trim() ? Number(value) : NaN;
}

// ---------- Shared weather panel ----------

function setupWeatherSection() {
  const section = document.getElementById("weather-section");
  if (section.dataset.weatherReady) return;
  section.innerHTML = `
      <div class="section-header">
        <h2>Weather & Time Zone</h2>
        <div class="unit-toggle" role="group" aria-label="Temperature unit">
          <button type="button" data-unit="celsius" aria-pressed="true" class="active">°C</button>
          <button type="button" data-unit="fahrenheit" aria-pressed="false">°F</button>
        </div>
      </div>

      <p id="weather-status" class="status" role="status" hidden></p>

      <div id="weather-content" hidden>
        <div class="location-line">
          <h3 id="weather-city"></h3>
          <span id="weather-description"></span>
        </div>

        <div class="cards">
          <div class="card">
            <div class="card-label">Temperature</div>
            <div class="card-value" id="temp-value">-</div>
            <div class="card-sub" id="feels-like"></div>
          </div>
          <div class="card">
            <div class="card-label">Wind speed</div>
            <div class="card-value" id="wind-value">-</div>
            <div class="card-sub" id="wind-gust"></div>
          </div>
          <div class="card">
            <div class="card-label">Sunrise / Sunset</div>
            <div class="card-value sun-value" id="sun-value">-</div>
          </div>
          <div class="card clock-card">
            <div class="card-label">Local time</div>
            <div class="card-value" id="local-clock">--:--:--</div>
            <div class="card-sub" id="local-date"></div>
            <div class="card-sub" id="tz-label"></div>
          </div>
        </div>

        <p class="card-sub" id="weather-updated"></p>

        <h3 class="forecast-title">Next ${HOURLY_HOURS} hours</h3>
        <div id="hourly-row" class="hourly-row"></div>

        <h3 class="forecast-title">5-day forecast</h3>
        <template id="forecast-card-template">
          <div class="forecast-card">
            <time class="forecast-day"></time>
            <span class="forecast-icon" aria-hidden="true"></span>
            <span class="forecast-condition"></span>
            <div class="forecast-temps">
              <span>High <strong class="forecast-high"></strong></span>
              <span>Low <strong class="forecast-low"></strong></span>
            </div>
            <span class="forecast-rain"></span>
          </div>
        </template>
        <div id="forecast-row" class="forecast-row"></div>
        <p class="card-sub">Weather data from <a href="https://open-meteo.com/">Open-Meteo</a></p>
      </div>`;
  const buttons = section.querySelectorAll("[data-unit]");
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      if (currentUnit === button.dataset.unit) return;
      currentUnit = button.dataset.unit;
      buttons.forEach((b) => {
        b.classList.toggle("active", b === button);
        b.setAttribute("aria-pressed", String(b === button));
      });
      if (lastLocation) {
        loadWeather(lastLocation.lat, lastLocation.lon, lastLocation.cityName);
      }
    });
  });
  // A page can show Celsius only (no °C/°F switch) by setting, before this file loads:
  //   window.CityLens = { weatherConfig: { celsiusOnly: true } };
  if (window.CityLens?.weatherConfig?.celsiusOnly) {
    currentUnit = "celsius";
    section.querySelector(".unit-toggle").remove();
  }
  section.dataset.weatherReady = "true";
}

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("location-form");
  if (!form) return; // The shared dashboard supplies coordinates via loadWeather().
  const loadSelection = () => {
    const { latitude, longitude, city } = form.elements;
    loadWeather(latitude.value, longitude.value, city.value.trim());
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    loadSelection();
  });
  loadSelection();
});

// CityLens integration: load the weather for the city chosen with Explore.
document.addEventListener("citylens:location", (event) => {
  if (!document.getElementById("weather-section")) return;
  const { latitude, longitude, city, country } = event.detail;
  loadWeather(latitude, longitude, country ? `${city}, ${country}` : city);
});
