const FALLBACK_LOCATION = {
  city: "北京",
  region: "北京市",
  latitude: 39.9042,
  longitude: 116.4074
};

const WEATHER_TTL_SECONDS = 900; // 15 分钟

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const bufA = enc.encode(String(a || ""));
  const bufB = enc.encode(String(b || ""));
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function authorize(request, env) {
  if (!env.ADMIN_KEY) return false;
  const inputKey = request.headers.get("X-Admin-Key") || "";
  if (!inputKey) return false;
  return timingSafeEqual(inputKey, env.ADMIN_KEY);
}

function json(data, status = 200, extraHeaders = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Vary": "X-Admin-Key",
      ...extraHeaders
    }
  });
}

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

async function searchCities(query, count = 6) {
  const q = String(query || "").trim();
  if (!q) return [];
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", q);
  url.searchParams.set("count", String(count));
  url.searchParams.set("language", "zh");
  url.searchParams.set("format", "json");

  const res = await fetch(url.toString(), {
    headers: { "User-Agent": "snail-nav/1.0" }
  });
  if (!res.ok) throw new Error(`城市检索服务异常 (${res.status})`);
  const data = await res.json();
  const list = Array.isArray(data.results) ? data.results : [];
  return list.map((item) => ({
    name: item.name,
    admin1: item.admin1 || "",
    country: item.country || "",
    latitude: item.latitude,
    longitude: item.longitude,
    timezone: item.timezone || "auto"
  }));
}

async function resolveLocation(request, url) {
  const lat = toFiniteNumber(url.searchParams.get("lat"));
  const lon = toFiniteNumber(url.searchParams.get("lon"));
  const cityParam = (url.searchParams.get("city") || "").trim().slice(0, 40);
  const regionParam = (url.searchParams.get("region") || "").trim().slice(0, 40);
  const autoLocate = url.searchParams.get("auto") === "1";

  // 1. 显式传入坐标
  if (lat !== null && lon !== null && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
    return {
      city: cityParam || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      region: regionParam,
      latitude: lat,
      longitude: lon,
      source: "coords"
    };
  }

  // 2. 显式要求自动定位或未指定城市时，优先用 Cloudflare 边缘定位
  const cf = request.cf || {};
  const cfLat = toFiniteNumber(cf.latitude);
  const cfLon = toFiniteNumber(cf.longitude);
  if ((autoLocate || !cityParam) && cfLat !== null && cfLon !== null) {
    return {
      city: (cf.city || "").trim() || FALLBACK_LOCATION.city,
      region: (cf.region || cf.country || "").trim(),
      latitude: cfLat,
      longitude: cfLon,
      source: "cf"
    };
  }

  // 3. 按城市名地理编码
  if (cityParam) {
    const matches = await searchCities(cityParam, 1);
    if (matches.length > 0) {
      return {
        city: matches[0].name,
        region: matches[0].admin1 || matches[0].country || "",
        latitude: matches[0].latitude,
        longitude: matches[0].longitude,
        source: "city"
      };
    }
  }

  // 4. 兜底：若 cf 定位可用则使用，否则使用北京
  if (cfLat !== null && cfLon !== null) {
    return {
      city: (cf.city || "").trim() || FALLBACK_LOCATION.city,
      region: (cf.region || cf.country || "").trim(),
      latitude: cfLat,
      longitude: cfLon,
      source: "cf"
    };
  }

  return { ...FALLBACK_LOCATION, source: "fallback" };
}

async function fetchForecast(location) {
  const latKey = Number(location.latitude).toFixed(2);
  const lonKey = Number(location.longitude).toFixed(2);
  const cacheUrl = `https://weather-cache.snail-nav.internal/v1?lat=${latKey}&lon=${lonKey}`;
  let cache = null;

  try {
    if (typeof caches !== "undefined" && caches.default) {
      cache = caches.default;
      const cached = await cache.match(cacheUrl);
      if (cached) {
        const cachedData = await cached.json();
        return {
          ...cachedData,
          city: location.city || cachedData.city,
          region: location.region || cachedData.region || ""
        };
      }
    }
  } catch {
    cache = null;
  }

  const apiUrl = new URL("https://api.open-meteo.com/v1/forecast");
  apiUrl.searchParams.set("latitude", String(location.latitude));
  apiUrl.searchParams.set("longitude", String(location.longitude));
  apiUrl.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day"
  );
  apiUrl.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min");
  apiUrl.searchParams.set("forecast_days", "4");
  apiUrl.searchParams.set("timezone", "auto");

  const res = await fetch(apiUrl.toString(), {
    headers: { "User-Agent": "snail-nav/1.0" }
  });
  if (!res.ok) throw new Error(`天气上游服务异常 (${res.status})`);
  const raw = await res.json();

  const cur = raw.current || {};
  const daily = raw.daily || {};
  const dates = Array.isArray(daily.time) ? daily.time : [];
  const codes = Array.isArray(daily.weather_code) ? daily.weather_code : [];
  const maxList = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const minList = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];

  const today = {
    date: dates[0] || "",
    code: Number.isFinite(codes[0]) ? codes[0] : (cur.weather_code ?? 0),
    min: Number.isFinite(minList[0]) ? Math.round(minList[0]) : null,
    max: Number.isFinite(maxList[0]) ? Math.round(maxList[0]) : null
  };

  // 取未来 3 天（跳过 index 0 今天）
  const forecast = [];
  for (let i = 1; i < Math.min(dates.length, 4); i++) {
    forecast.push({
      date: dates[i],
      code: Number.isFinite(codes[i]) ? codes[i] : 0,
      min: Number.isFinite(minList[i]) ? Math.round(minList[i]) : null,
      max: Number.isFinite(maxList[i]) ? Math.round(maxList[i]) : null
    });
  }

  const payload = {
    city: location.city,
    region: location.region || "",
    latitude: Number(location.latitude),
    longitude: Number(location.longitude),
    timezone: raw.timezone || "",
    source: location.source || "unknown",
    updatedAt: new Date().toISOString(),
    current: {
      temp: Number.isFinite(cur.temperature_2m) ? Math.round(cur.temperature_2m) : null,
      feelsLike: Number.isFinite(cur.apparent_temperature) ? Math.round(cur.apparent_temperature) : null,
      humidity: Number.isFinite(cur.relative_humidity_2m) ? Math.round(cur.relative_humidity_2m) : null,
      windSpeed: Number.isFinite(cur.wind_speed_10m) ? Math.round(cur.wind_speed_10m) : null,
      code: Number.isFinite(cur.weather_code) ? cur.weather_code : 0,
      isDay: cur.is_day === undefined ? true : cur.is_day === 1
    },
    today,
    forecast
  };

  if (cache) {
    try {
      await cache.put(
        cacheUrl,
        new Response(JSON.stringify(payload), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `public, max-age=${WEATHER_TTL_SECONDS}`
          }
        })
      );
    } catch {
      // 忽略本地开发环境的 Cache API 写入限制
    }
  }

  return payload;
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!env.ADMIN_KEY) {
    return json({ error: "服务端未配置 ADMIN_KEY 环境变量" }, 500);
  }
  if (!authorize(request, env)) {
    return json({ error: "需要登录后才能获取天气数据" }, 401);
  }

  const url = new URL(request.url);
  const action = url.searchParams.get("action") || "forecast";

  try {
    if (action === "search") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return json({ results: [] });
      const results = await searchCities(q, 6);
      return json({ results }, 200, { "Cache-Control": "private, max-age=3600" });
    }

    const location = await resolveLocation(request, url);
    const weather = await fetchForecast(location);
    return json(weather, 200, { "Cache-Control": `private, max-age=${WEATHER_TTL_SECONDS}` });
  } catch (err) {
    return json({ error: "获取天气数据失败", detail: err.message }, 502);
  }
}
