/*
 * Nearby facilities UI module
 * Builds the facility combobox, runs Overpass searches through overpass.js,
 * shows a loading bar while requests are in flight, and renders the results.
 * Listens for citylens:location to search around the explored city.
 *
 * Expected elements: #facility-select, #fac-lat, #fac-lon, #fac-radius,
 * #fac-search-btn, #fac-loading, #fac-bar-fill, #fac-loading-text, #fac-status, #fac-results.
 * Optional: #fac-place (shows the city being searched around), #fac-info (message).
 *
 * - If a search fails (e.g. HTTP 504), the results that were on screen before stay
 *   there and the Facility combobox goes back to that choice.
 * - New requests are only sent for the explored place: if the Country or City field
 *   changes after Explore, Explore must be pressed again before anything new is fetched.
 * - The check happens immediately when Search is clicked, before any request is sent:
 *   - if the selected facility was already found for the selected country + city
 *     (as typed in the fields) and radius, it is shown at once - no request
 *   - otherwise it is requested (only for the explored place; a different, never
 *     searched place asks to press Explore first)
 *   - a message (#fac-info) says whether it was already found or just requested
 *   - found facilities are saved in the browser (localStorage), keyed by country +
 *     city + coordinates + radius + facility, so they survive a page reload
 */

window.CityLens = window.CityLens || {};

(function () {
  const $ = (id) => document.getElementById(id);

  function esc(value) {
    const d = document.createElement("div");
    d.textContent = String(value);
    return d.innerHTML;
  }

  function formatDistance(m) {
    return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`;
  }

  /* ---------- combobox ---------- */
  function fillFacilitySelect() {
    const { FACILITIES } = CityLens.overpass;
    const select = $("facility-select");
    select.innerHTML = "";
    const all = document.createElement("option");
    all.value = "all";
    all.textContent = "All facilities";
    select.appendChild(all);
    FACILITIES.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f.key;
      opt.textContent = f.label;
      select.appendChild(opt);
    });
    select.value = FACILITIES[0].key;
  }

  /* ---------- loading bar ---------- */
  const bar = {
    show() { $("fac-loading").hidden = false; this.set(0, ""); },
    hide() { $("fac-loading").hidden = true; },
    set(percent, text, busy = true) {
      const fill = $("fac-bar-fill");
      fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
      fill.classList.toggle("busy", busy);
      fill.parentElement.setAttribute("aria-valuenow", Math.round(percent));
      $("fac-loading-text").textContent = text;
    },
  };

  /* ---------- results ---------- */
  function renderGroup(target, facility, results, reused = false) {
    const wrap = document.createElement("section");
    wrap.className = "fac-group";
    const items = results.length
      ? `<ul class="fac-list">${results.map((r) => `
          <li>
            <a href="https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lon}#map=17/${r.lat}/${r.lon}"
               target="_blank" rel="noopener">${esc(r.name)}</a>
            <span class="fac-dist">${formatDistance(r.distance)}</span>
          </li>`).join("")}</ul>`
      : `<p class="fac-empty">No ${esc(facility.label.toLowerCase())} found in this area.</p>`;
    const tag = reused ? " · already found" : "";
    wrap.innerHTML = `<h3>${esc(facility.label)} <small>${results.length} found${tag}</small></h3>${items}`;
    target.appendChild(wrap);
  }

  /* ---------- search ---------- */
  let running = false;
  // What is currently on screen, so a failed search can go back to it.
  let shown = null; // { choice: "hotels", label: "Hotels" } or null
  let lastRequestAt = 0; // time of the last real Overpass request

  /* ---------- already-found facilities (saved in the browser) ---------- */
  // Every successful result is saved in localStorage, so it is still there after a
  // reload. An entry is identified by everything that changes the data:
  // country + city (as typed), coordinates, radius and facility type.
  const STORE_KEY = "citylens.facilities.found";
  const STORE_MAX = 100; // keep the newest entries only

  const fieldValue = (id) => ($(id) ? $(id).value.trim().toLowerCase() : "");
  const coord = (n) => Number(n).toFixed(4); // ~11 m: same place, same coordinates

  function readStore() {
    try {
      const data = JSON.parse(localStorage.getItem(STORE_KEY));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  // Finds a saved result. lat/lon are optional: when the typed place was not just
  // explored its coordinates are unknown, so country + city decide.
  function getFound(country, city, radius, facility, lat, lon) {
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);
    return readStore().find((e) =>
      e.country === country && e.city === city && e.radius === radius && e.facility === facility.key
      && (!hasCoords || (e.lat === coord(lat) && e.lon === coord(lon)))) || null;
  }

  function saveFound(country, city, radius, facility, lat, lon, results, placeName) {
    const entry = { country, city, lat: coord(lat), lon: coord(lon), radius, facility: facility.key,
      results, placeName, savedAt: Date.now() };
    const others = readStore().filter((e) => !(e.country === country && e.city === city && e.radius === radius
      && e.facility === facility.key && e.lat === entry.lat && e.lon === entry.lon));
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify([entry, ...others].slice(0, STORE_MAX)));
    } catch (err) {
      console.warn("Facilities: could not save in the browser:", err.message);
    }
  }

  /* ---------- messages ---------- */
  function showInfo(kind, text) {
    const el = $("fac-info");
    if (!el) return;
    el.className = `fac-info ${kind}`;
    el.textContent = text;
    el.hidden = false;
    void el.offsetWidth; // restart the flash animation so a repeated message is noticed
    el.classList.add("flash");
  }

  function hideInfo() {
    if ($("fac-info")) $("fac-info").hidden = true;
  }

  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const joinLabels = (labels) =>
    labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}` : labels[0] || "";

  /* ---------- location check ---------- */
  // The place of the last Explore (field text + coordinates used for requests).
  let explored = null; // { country, city, name }
  let showingChangeMessage = false;
  const CHANGED_HINT =
    "The country or city has changed. Search shows facilities already found there; for anything new, press Explore first.";

  function locationChanged() {
    if (!explored) return false;
    return fieldValue("country-input") !== explored.country || fieldValue("city-input") !== explored.city;
  }

  // Runs whenever the Country/City fields change: only shows a hint (Search stays usable,
  // because it can still show facilities already found for the typed place).
  function checkLocation() {
    const changed = locationChanged();
    if (changed) {
      $("fac-status").textContent = CHANGED_HINT;
      showingChangeMessage = true;
    } else if (showingChangeMessage) {
      $("fac-status").textContent = "";
      showingChangeMessage = false;
    }
    return changed;
  }

  async function search() {
    if (running) return;
    const { FACILITIES, OVERPASS_URLS, DELAY_MS, findFacilities, sleep } = CityLens.overpass;

    // 1) Read what is selected right now (immediately on click).
    const country = fieldValue("country-input");
    const city = fieldValue("city-input");
    const radius = parseInt($("fac-radius").value, 10);
    const choice = $("facility-select").value;
    const list = choice === "all" ? FACILITIES : FACILITIES.filter((f) => f.key === choice);

    if (!Number.isFinite(radius) || radius <= 0) {
      $("fac-status").textContent = "Enter a radius greater than 0.";
      return;
    }

    // 2) Check BEFORE sending any request: was this facility already found (and saved
    //    in the browser) for this country + city + coordinates + radius? Then show it
    //    right away - no request at all.
    const here = explored && !locationChanged() ? explored : null; // coordinates known?
    const cached = list.map((f) => getFound(country, city, radius, f, here?.lat, here?.lon));
    if (cached.every(Boolean)) {
      const box = document.createDocumentFragment();
      list.forEach((f, i) => renderGroup(box, f, cached[i].results, true));
      $("fac-results").replaceChildren(box);
      shown = { choice, label: $("facility-select").selectedOptions[0].textContent };
      const placeName = cached[0].placeName;
      if ($("fac-place")) $("fac-place").textContent = placeName;
      $("fac-status").textContent = "";
      showingChangeMessage = false;
      showInfo("reused", `✓ Already found: ${joinLabels(list.map((f) => f.label.toLowerCase()))} in ${placeName} `
        + `(radius ${radius} m), saved in this browser. Shown immediately - no request was sent.`);
      return;
    }

    // 3) Not found before. New requests are only allowed for the explored place,
    //    so the old coordinates are never used for a different country/city.
    if (!explored || locationChanged()) {
      hideInfo();
      $("fac-status").textContent = "This place hasn't been searched yet. Press Explore first, then Search.";
      showingChangeMessage = true;
      return;
    }

    const lat = parseFloat($("fac-lat").value);
    const lon = parseFloat($("fac-lon").value);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      $("fac-status").textContent = "Press Explore first, then Search.";
      return;
    }

    // 4) Request what is missing (facilities already found are still reused).
    running = true;
    $("fac-search-btn").disabled = true;
    $("facility-select").disabled = true;
    $("fac-radius").disabled = true;
    hideInfo();
    $("fac-status").textContent = "";
    if ($("fac-place")) $("fac-place").textContent = explored.name;
    // Keep the current results on screen until the new search has finished.
    const fresh = document.createDocumentFragment();
    bar.show();

    let failed = 0;
    const reusedLabels = [];
    const requestedLabels = [];
    const errors = [];
    for (let i = 0; i < list.length; i++) {
      const facility = list[i];
      const stepStart = (i / list.length) * 100;
      const stepSize = 100 / list.length;
      const saved = getFound(country, city, radius, facility, lat, lon);

      if (saved) {
        reusedLabels.push(facility.label.toLowerCase());
        renderGroup(fresh, facility, saved.results, true);
        bar.set(stepStart + stepSize, `${facility.label} already found for this place`);
        continue;
      }

      // Keep at least DELAY_MS between real requests, also across separate searches.
      const waitMs = lastRequestAt + DELAY_MS - Date.now();
      if (waitMs > 0) {
        bar.set(stepStart, `Waiting ${Math.ceil(waitMs / 1000)}s before the next request...`);
        await sleep(waitMs);
      }
      lastRequestAt = Date.now();

      try {
        const results = await findFacilities(facility, lat, lon, radius, (url, mirror) => {
          const pct = stepStart + stepSize * ((mirror + 0.5) / (OVERPASS_URLS.length + 1));
          bar.set(pct, `Searching for ${facility.label.toLowerCase()}...`);
        });
        // Only successful results are saved (a failed one is requested again next time).
        saveFound(country, city, radius, facility, lat, lon, results, explored.name);
        requestedLabels.push(facility.label.toLowerCase());
        renderGroup(fresh, facility, results);
      } catch (err) {
        failed++;
        errors.push(facility.label.toLowerCase());
        console.warn(`Facilities: ${facility.label} failed:`, err.message); // technical details for developers
      }
      bar.set(stepStart + stepSize, `${i + 1} of ${list.length} done`);
    }

    const select = $("facility-select");
    if (failed === list.length) {
      // Everything failed: leave the previous results on screen and
      // put the combobox back to the facility they belong to.
      if (shown) select.value = shown.choice;
    } else {
      // At least one request worked ("All facilities" can partly fail): show the new results.
      $("fac-results").replaceChildren(fresh);
      shown = { choice, label: select.selectedOptions[0].textContent };
    }
    // Friendly message only, e.g. "Couldn't load cinemas right now. Please try again."
    $("fac-status").textContent = errors.length
      ? `Couldn't load ${errors.join(" and ")} right now. Please try again.`
      : "";
    if (requestedLabels.length) {
      showInfo("fetched", `Found ${joinLabels(requestedLabels)} in ${explored.name} (radius ${radius} m) from the server.`
        + (reusedLabels.length ? ` ${cap(joinLabels(reusedLabels))} already found, so not requested again.` : ""));
    }
    bar.set(100, failed ? `Finished with ${failed} error(s).` : "Done.", false);
    setTimeout(() => bar.hide(), 1200);
    $("fac-search-btn").disabled = false;
    $("facility-select").disabled = false;
    $("fac-radius").disabled = false;
    running = false;
    showingChangeMessage = false;
    checkLocation(); // the fields may have been edited while the search was running
  }

  // After Explore: search around the chosen city and clear old results.
  document.addEventListener("citylens:location", (e) => {
    const d = e.detail;
    if ($("fac-lat")) $("fac-lat").value = d.latitude;
    if ($("fac-lon")) $("fac-lon").value = d.longitude;
    if ($("fac-place")) $("fac-place").textContent = `${d.city}, ${d.country}`;
    if ($("fac-results")) $("fac-results").innerHTML = "";
    shown = null;
    if ($("fac-status")) $("fac-status").textContent = "";
    // Remember the field text for this Explore (part of the "already found" key).
    explored = {
      country: fieldValue("country-input"),
      city: fieldValue("city-input"),
      name: `${d.city}, ${d.country}`,
      lat: Number(d.latitude),
      lon: Number(d.longitude),
    };
    hideInfo();
    showingChangeMessage = false;
  });

  document.addEventListener("DOMContentLoaded", () => {
    if (!$("facility-select") || !CityLens.overpass) return;
    fillFacilitySelect();
    // The check happens when Search is clicked (no automatic search on change).
    $("fac-search-btn").addEventListener("click", search);
    // Hint whenever the country or city is changed.
    ["country-input", "city-input"].forEach((id) => {
      // setTimeout: run after countries.js, which clears the City field when the country changes.
      if ($(id)) $(id).addEventListener("input", () => setTimeout(checkLocation, 0));
    });
  });

  window.CityLens.facilities = { search };
})();
