window.CityLens = window.CityLens || {};

(function () {
  const WIKI_API = "https://en.wikipedia.org/w/api.php";

  const SEARCH_RADIUS = 10000;
  const CANDIDATES = 50;
  const MAX_ATTRACTIONS = 10;

  const EXCLUDE_WORDS = [
    "station", "railway", "subway", "metro line", "bus ", "expressway", "highway", "road",
    "school", "university", "college", "academy", "hospital", "clinic",
    "company", "corporation", "headquarters", "office", "embassy", "ministry", "agency",
    "apartment", "residential", "neighborhood", "neighbourhood", "district", "ward",
    "event", "attack", "incident", "disaster", "election", "championship", "tournament",
    "person", "politician", "album", "song", "film", "television", "newspaper", "magazine"
  ];

  const ATTRACTION_CATEGORIES = [
    { label: "Hotel",           icon: "🏨", words: ["hotel", "resort", "ryokan"] },
    { label: "Museum",          icon: "🏛️", words: ["museum"] },
    { label: "Gallery",         icon: "🖼️", words: ["gallery", "art centre", "art center"] },
    { label: "Temple & Shrine", icon: "⛩️", words: ["temple", "shrine", "pagoda"] },
    { label: "Church",          icon: "⛪", words: ["church", "cathedral", "basilica", "chapel", "abbey"] },
    { label: "Mosque",          icon: "🕌", words: ["mosque"] },
    { label: "Park & Garden",   icon: "🌳", words: ["park", "garden", "botanical"] },
    { label: "Palace & Castle", icon: "🏰", words: ["palace", "castle", "fortress", "citadel"] },
    { label: "Landmark",        icon: "🗼", words: ["tower", "skyscraper", "monument", "memorial", "statue",
                                                    "landmark", "bridge", "fountain", "square", "plaza", "gate"] },
    { label: "Entertainment",   icon: "🎭", words: ["theatre", "theater", "opera", "concert hall", "zoo",
                                                    "aquarium", "amusement", "observatory"] },
    { label: "Market",          icon: "🛍️", words: ["market", "bazaar"] },
    { label: "Historic site",   icon: "📜", words: ["historic", "heritage", "ruins", "archaeological"] }
  ];

  function classifyAttraction(title, description, geoType) {
    const desc = (description || "").toLowerCase();
    const text = `${(title || "").toLowerCase()} ${desc}`;

    if (EXCLUDE_WORDS.some(word => desc.includes(word))) return null;

    const category = ATTRACTION_CATEGORIES.find(cat => cat.words.some(word => text.includes(word)));
    if (category) return { label: category.label, icon: category.icon };

    if (geoType === "landmark") return { label: "Landmark", icon: "🗼" };

    return null;
  }

  function buildUrl(params) {
    const query = new URLSearchParams({ ...params, format: "json", origin: "*" });
    return `${WIKI_API}?${query.toString()}`;
  }

  async function wikiRequest(params) {
    const response = await fetch(buildUrl(params));
    if (!response.ok) {
      throw new Error(`Wikipedia request failed (HTTP ${response.status})`);
    }
    const data = await response.json();
    if (data.error) {
      throw new Error(`Wikipedia error: ${data.error.info}`);
    }
    return data;
  }

  async function getCityDescription(city) {
    const data = await wikiRequest({
      action: "query",
      prop: "extracts|pageimages|description",
      exintro: 1,
      explaintext: 1,
      pithumbsize: 800,
      redirects: 1,
      titles: city
    });

    const page = Object.values(data.query.pages)[0];
    if (!page || page.missing !== undefined) return null;

    return {
      pageId: page.pageid,
      title: page.title,
      shortDescription: page.description || "",
      description: page.extract || "No description available.",
      image: page.thumbnail ? page.thumbnail.source : null,
      url: `https://en.wikipedia.org/?curid=${page.pageid}`
    };
  }

  async function getNearbyArticles(latitude, longitude, radius = SEARCH_RADIUS, limit = CANDIDATES) {
    const data = await wikiRequest({
      action: "query",
      list: "geosearch",
      gscoord: `${latitude}|${longitude}`,
      gsradius: radius,
      gslimit: limit,
      gsprop: "type"
    });

    const list = (data.query && data.query.geosearch) || [];
    return list.map(item => ({
      pageId: item.pageid,
      title: item.title,
      dist: item.dist,
      type: item.type || null
    }));
  }

  async function getShortDescriptions(pageIds) {
    if (pageIds.length === 0) return new Map();
    const data = await wikiRequest({
      action: "query",
      prop: "description|pageimages",
      piprop: "thumbnail",
      pithumbsize: 500,
      pilimit: "max",
      pageids: pageIds.join("|")
    });
    const pages = Object.values(data.query.pages).filter(p => p.missing === undefined);
    return new Map(pages.map(p => [p.pageid, {
      shortDescription: p.description || "",
      image: p.thumbnail ? p.thumbnail.source : null
    }]));
  }

  async function getArticleExtracts(pageIds) {
    if (pageIds.length === 0) return new Map();
    const data = await wikiRequest({
      action: "query",
      prop: "extracts",
      exintro: 1,
      explaintext: 1,
      exlimit: "max",
      pageids: pageIds.join("|")
    });
    const pages = Object.values(data.query.pages).filter(p => p.missing === undefined);
    return new Map(pages.map(p => [p.pageid, p.extract || ""]));
  }

  async function getNearbyAttractions(latitude, longitude) {
    const nearby = await getNearbyArticles(latitude, longitude);
    if (nearby.length === 0) return [];

    const info = await getShortDescriptions(nearby.map(a => a.pageId));

    const attractions = nearby
      .map(article => {
        const details = info.get(article.pageId) || {};
        const category = classifyAttraction(article.title, details.shortDescription, article.type);
        return category ? { ...article, ...details, category } : null;
      })
      .filter(Boolean)
      .slice(0, MAX_ATTRACTIONS);

    const extracts = await getArticleExtracts(attractions.map(a => a.pageId));

    return attractions.map(a => ({
      pageId: a.pageId,
      title: a.title,
      dist: a.dist,
      category: a.category,
      shortDescription: a.shortDescription,
      description: extracts.get(a.pageId) || a.shortDescription || "No description available.",
      image: a.image,
      url: `https://en.wikipedia.org/?curid=${a.pageId}`
    }));
  }

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text ?? "";
    return div.innerHTML;
  }

  function shorten(text, max = 220) {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const lastSentence = cut.lastIndexOf(". ");
    if (lastSentence > max * 0.5) return cut.slice(0, lastSentence + 1);
    const lastSpace = cut.lastIndexOf(" ");
    return cut.slice(0, lastSpace > 0 ? lastSpace : max).trim() + "…";
  }

  function formatDistance(meters) {
    return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
  }

  function skeletonCards(count) {
    return `<div class="tl-grid">${'<div class="tl-card tl-skeleton"></div>'.repeat(count)}</div>`;
  }

  async function renderCityIntro(container, city) {
    container.innerHTML = `<div class="tl-hero tl-skeleton"></div>`;
    try {
      const info = await getCityDescription(city);
      if (!info) {
        container.innerHTML = `<div class="tl-message tl-empty">No Wikipedia article found for <b>${escapeHtml(city)}</b>.</div>`;
        return;
      }
      const bg = info.image ? `style="background-image:url('${info.image}')"` : "";
      container.innerHTML = `
        <div class="tl-hero ${info.image ? "" : "tl-hero-noimg"}" ${bg}>
          <div class="tl-hero-overlay">
            <span class="tl-eyebrow">Discover</span>
            <h3>${escapeHtml(info.title)}</h3>
            ${info.shortDescription ? `<p class="tl-tagline">${escapeHtml(info.shortDescription)}</p>` : ""}
          </div>
        </div>
        <div class="tl-intro-text">
          <p>${escapeHtml(shorten(info.description, 650))}</p>
          <a class="tl-link" href="${info.url}" target="_blank" rel="noopener">Read more on Wikipedia →</a>
        </div>`;
    } catch (error) {
      container.innerHTML = `<div class="tl-message tl-error">Could not load city information. ${escapeHtml(error.message)}</div>`;
    }
  }

  async function renderNearbyPlaces(container, latitude, longitude) {
    container.innerHTML = skeletonCards(4);
    try {
      const places = await getNearbyAttractions(latitude, longitude);
      if (places.length === 0) {
        container.innerHTML = `<div class="tl-message tl-empty">No tourist attractions found nearby.</div>`;
        return;
      }
      container.innerHTML = `
        <div class="tl-grid">
          ${places.map(place => `
            <article class="tl-card">
              <div class="tl-card-img">
                ${place.image
                  ? `<img src="${place.image}" alt="${escapeHtml(place.title)}" loading="lazy">`
                  : `<div class="tl-noimg">${place.category.icon}</div>`}
                <span class="tl-badge">${place.category.icon} ${escapeHtml(place.category.label)}</span>
              </div>
              <div class="tl-card-body">
                <h4>${escapeHtml(place.title)}</h4>
                <span class="tl-distance">📍 ${formatDistance(place.dist)} from city centre</span>
                <p>${escapeHtml(shorten(place.description, 180))}</p>
                <a class="tl-link" href="${place.url}" target="_blank" rel="noopener">Read more →</a>
              </div>
            </article>`).join("")}
        </div>
        <p class="tl-source">Source: Wikipedia · articles within ${SEARCH_RADIUS / 1000} km, filtered to tourist attractions</p>`;
    } catch (error) {
      container.innerHTML = `<div class="tl-message tl-error">Could not load tourist attractions. ${escapeHtml(error.message)}</div>`;
    }
  }

  async function renderTourismSection(location) {
    const section = document.getElementById("tourism");
    const introEl = document.getElementById("city-intro");
    const placesEl = document.getElementById("nearby-places");
    if (!section || !introEl || !placesEl) return;
    section.hidden = false;

    await Promise.allSettled([
      renderCityIntro(introEl, location.city),
      renderNearbyPlaces(placesEl, location.latitude, location.longitude)
    ]);
  }

  document.addEventListener("citylens:location", (e) => {
    renderTourismSection({
      city: e.detail.city,
      latitude: e.detail.latitude,
      longitude: e.detail.longitude
    });
  });

  window.CityLens.wikipedia = {
    getCityDescription,
    getNearbyArticles,
    getNearbyAttractions,
    renderTourismSection
  };
})();
