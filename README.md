# CityLens – Global City Explorer

## Group members

| Name | Student ID |
|------|------------|
| Sultan Thaer| 1203147 |
| Ahmad Abulatifa | 1231501 |
| Yusra Tareq | 1210900 |

## Project description

CityLens is a web app for exploring any city in the world. You choose a country and a
city, press **Explore**, and the page shows:

- **Country info and currency:** details about the country and a live currency converter from USD.
- **Top tourist attractions:** a short introduction to the city and notable places nearby from Wikipedia.
- **Nearby facilities:** hotels, restaurants, hospitals and other facilities within a radius you choose,
  with distances and map links. Results you have already found are saved in the browser and shown
  again straight away, with no new request.
- **Weather & time:** current weather, "feels like" temperature, sunrise and sunset, a 12-hour and 5-day
  forecast, and the city's local time and time zone.

### APIs used

All the APIs are free and none of them needs an API key.

| Feature | API |
|---------|-----|
| Country and city lists | [CountriesNow API](https://countriesnow.space/) |
| City coordinates (geocoding) | [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api) |
| Currency exchange rates | [ExchangeRate-API (open.er-api.com)](https://www.exchangerate-api.com/docs/free) |
| Tourist attractions | [Wikipedia (MediaWiki) API](https://www.mediawiki.org/wiki/API:Main_page) |
| Nearby facilities | [OpenStreetMap Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) |
| Weather and time zone | [Open-Meteo Forecast API](https://open-meteo.com/en/docs) |

## How to run

**Required libraries:** none. The project is plain HTML, CSS and JavaScript. It doesn't use
Node.js, npm, a build step or any external library. An internet connection is required,
because the data comes from the APIs listed above.

1. Clone or download this repository.
2. Open the `assignment1/CityLens` folder.
3. Open `index2.html` in a modern web browser (Chrome, Edge or Firefox).

If a browser blocks requests when the file is opened directly, serve the folder from a local
web server instead. Either of these works:

- **VS Code:** right-click `index2.html` and choose **Open with Live Server** (this needs the Live Server extension).
- **Python:** run `python -m http.server 8000` inside the `CityLens` folder, then open
  <http://localhost:8000/index2.html>.

## Project structure

```
CityLens/
├── index2.html        # main page (all features)
├── index.html         # earlier version of the page
├── css/
│   ├── style.css      # main styles
│   └── weather.css    # weather panel styles
└── js/
    ├── countries.js   # country/city lists (CountriesNow)
    ├── geocoding.js   # city coordinates (Open-Meteo Geocoding)
    ├── currency.js    # currency converter (ExchangeRate-API)
    ├── wikipedia.js   # city intro and attractions (Wikipedia)
    ├── overpass.js    # facility queries (Overpass API)
    ├── facilities.js  # nearby facilities panel
    ├── weather.js     # weather and local time (Open-Meteo)
    └── dashboard.js   # connects everything after Explore
```
