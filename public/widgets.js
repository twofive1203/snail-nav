(function (global) {
  const CITY_STORAGE_KEY = "nebula_weather_city_v1";
  const WEATHER_CACHE_KEY = "nebula_weather_cache_v1";
  const CACHE_TTL_MS = 15 * 60 * 1000;

  const WEEKDAYS_FULL = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const WEEKDAYS_SHORT = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  const LUNAR_MONTHS = [
    "", "正月", "二月", "三月", "四月", "五月", "六月",
    "七月", "八月", "九月", "十月", "冬月", "腊月"
  ];
  const LUNAR_DAYS = [
    "", "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
    "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
    "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"
  ];

  const SOLAR_FESTIVALS = {
    "1-1": "元旦",
    "5-1": "劳动节",
    "10-1": "国庆节",
    "12-25": "圣诞节"
  };

  const LUNAR_FESTIVALS = {
    "1-1": "春节",
    "1-15": "元宵",
    "5-5": "端午",
    "7-7": "七夕",
    "8-15": "中秋",
    "9-9": "重阳",
    "12-8": "腊八"
  };

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function dateKey(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function sameDay(a, b) {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  // WMO 天气代码映射
  function describeWeather(code, isDay = true) {
    const c = Number(code);
    if (c === 0) return { text: isDay ? "晴" : "晴夜", icon: isDay ? "☀️" : "🌙" };
    if (c === 1) return { text: "大部晴朗", icon: isDay ? "🌤️" : "🌙" };
    if (c === 2) return { text: "多云", icon: isDay ? "⛅" : "☁️" };
    if (c === 3) return { text: "阴天", icon: "☁️" };
    if (c === 45 || c === 48) return { text: "有雾", icon: "🌫️" };
    if (c === 51 || c === 53 || c === 55) return { text: "毛毛雨", icon: "🌦️" };
    if (c === 56 || c === 57) return { text: "冻毛毛雨", icon: "🌧️" };
    if (c === 61) return { text: "小雨", icon: "🌦️" };
    if (c === 63) return { text: "中雨", icon: "🌧️" };
    if (c === 65) return { text: "大雨", icon: "🌧️" };
    if (c === 66 || c === 67) return { text: "冻雨", icon: "🌧️" };
    if (c === 71) return { text: "小雪", icon: "🌨️" };
    if (c === 73) return { text: "中雪", icon: "❄️" };
    if (c === 75) return { text: "大雪", icon: "❄️" };
    if (c === 77) return { text: "雪粒", icon: "🌨️" };
    if (c === 80 || c === 81 || c === 82) return { text: "阵雨", icon: "🌦️" };
    if (c === 85 || c === 86) return { text: "阵雪", icon: "🌨️" };
    if (c === 95) return { text: "雷阵雨", icon: "⛈️" };
    if (c === 96 || c === 99) return { text: "雷暴冰雹", icon: "⛈️" };
    return { text: "多云", icon: "⛅" };
  }

  // 零依赖原生农历解析（基于 Intl Chinese Calendar）
  let lunarFormatter = null;
  try {
    lunarFormatter = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });
  } catch {
    lunarFormatter = null;
  }

  const lunarCache = new Map();

  function parseLunarMonth(raw) {
    const str = String(raw || "").trim();
    const isLeap = str.includes("闰");
    const clean = str.replace("闰", "").replace("月", "").trim();
    const textToNum = {
      "正": 1, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6,
      "七": 7, "八": 8, "九": 9, "十": 10, "十一": 11, "冬": 11, "十二": 12, "腊": 12
    };
    let monthNum = Number(clean);
    if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      monthNum = textToNum[clean] || 0;
    }
    const baseName = monthNum ? LUNAR_MONTHS[monthNum] : (str.endsWith("月") ? str.replace("闰", "") : `${clean}月`);
    return {
      isLeap,
      monthNum,
      monthText: `${isLeap ? "闰" : ""}${baseName}`
    };
  }

  function parseLunarDay(raw) {
    const str = String(raw || "").trim().replace("日", "");
    const num = Number(str);
    if (Number.isInteger(num) && num >= 1 && num <= 30) {
      return { dayNum: num, dayText: LUNAR_DAYS[num] };
    }
    const idx = LUNAR_DAYS.indexOf(str);
    return { dayNum: idx > 0 ? idx : 0, dayText: str };
  }

  function getLunarBase(date) {
    const key = dateKey(date);
    if (lunarCache.has(key)) return lunarCache.get(key);

    if (!lunarFormatter) {
      const empty = { yearName: "", monthText: "", dayText: "", monthNum: 0, dayNum: 0, isLeap: false };
      lunarCache.set(key, empty);
      return empty;
    }

    try {
      const parts = lunarFormatter.formatToParts(date);
      const map = {};
      for (const p of parts) {
        if (!map[p.type]) map[p.type] = p.value;
      }
      const yearName = (map.yearName || "").replace(/年$/, "");
      const m = parseLunarMonth(map.month);
      const d = parseLunarDay(map.day);
      const info = {
        yearName,
        monthText: m.monthText,
        dayText: d.dayText,
        monthNum: m.monthNum,
        dayNum: d.dayNum,
        isLeap: m.isLeap
      };
      lunarCache.set(key, info);
      return info;
    } catch {
      const empty = { yearName: "", monthText: "", dayText: "", monthNum: 0, dayNum: 0, isLeap: false };
      lunarCache.set(key, empty);
      return empty;
    }
  }

  function getLunarInfo(date) {
    const base = getLunarBase(date);
    let festival = "";

    // 1. 农历传统节日优先
    if (!base.isLeap && base.monthNum && base.dayNum) {
      const lKey = `${base.monthNum}-${base.dayNum}`;
      if (LUNAR_FESTIVALS[lKey]) {
        festival = LUNAR_FESTIVALS[lKey];
      } else if (base.monthNum === 12 && base.dayNum >= 29) {
        const nextDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
        const nextLunar = getLunarBase(nextDay);
        if (!nextLunar.isLeap && nextLunar.monthNum === 1 && nextLunar.dayNum === 1) {
          festival = "除夕";
        }
      }
    }

    // 2. 公历固定节日
    if (!festival) {
      const sKey = `${date.getMonth() + 1}-${date.getDate()}`;
      if (SOLAR_FESTIVALS[sKey]) festival = SOLAR_FESTIVALS[sKey];
    }

    const shortLabel = festival || (base.dayNum === 1 ? base.monthText : base.dayText);
    const fullText = base.monthText && base.dayText
      ? `${base.yearName ? base.yearName + "年 " : ""}农历${base.monthText}${base.dayText}`
      : "";

    return {
      ...base,
      festival,
      shortLabel,
      fullText
    };
  }

  function formatForecastDay(isoDate, idx) {
    if (idx === 0) return "明天";
    if (idx === 1) return "后天";
    const parts = String(isoDate || "").split("-").map(Number);
    if (parts.length === 3) {
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      return WEEKDAYS_SHORT[d.getDay()];
    }
    return isoDate || "";
  }

  function readSavedCity() {
    try {
      const raw = localStorage.getItem(CITY_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Number.isFinite(Number(parsed.latitude)) && Number.isFinite(Number(parsed.longitude))) {
        return {
          name: String(parsed.name || "").trim(),
          region: String(parsed.region || "").trim(),
          latitude: Number(parsed.latitude),
          longitude: Number(parsed.longitude)
        };
      }
    } catch {
      // 忽略损坏缓存
    }
    return null;
  }

  function saveUserCity(city) {
    try {
      if (!city) localStorage.removeItem(CITY_STORAGE_KEY);
      else localStorage.setItem(CITY_STORAGE_KEY, JSON.stringify(city));
    } catch {
      // 忽略存储限制
    }
  }

  function readWeatherCache(cacheKey) {
    try {
      const raw = localStorage.getItem(WEATHER_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.cacheKey !== cacheKey || !parsed.data) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function writeWeatherCache(cacheKey, data) {
    try {
      localStorage.setItem(
        WEATHER_CACHE_KEY,
        JSON.stringify({ cacheKey, fetchedAt: Date.now(), data })
      );
    } catch {
      // 忽略存储限制
    }
  }

  function createNavWidgets(options) {
    const { bentoSlot, heroClassicEl, classicTimeEl, classicDateEl, getAdminKey } = options;

    let unlocked = false;
    let widgetConfig = { weatherEnabled: false, calendarEnabled: false, defaultCity: "" };
    let weatherState = { status: "idle", data: null, error: "" };
    let openPopover = null; // null | "weather" | "calendar"
    let cityPickerOpen = false;
    let citySearchResults = [];
    let citySearching = false;
    let citySearchError = "";
    let citySearchTimer = null;
    let weatherRequestSeq = 0;

    const todayInit = new Date();
    let viewYear = todayInit.getFullYear();
    let viewMonth = todayInit.getMonth();
    let selectedDate = new Date(todayInit.getFullYear(), todayInit.getMonth(), todayInit.getDate());
    let lastRenderedDayKey = dateKey(todayInit);
    let lastRenderedTimeStr = "";
    let lastRenderedLunarDayKey = "";
    let clockTimer = null;

    let bentoTimeEl = null;
    let compactDateEl = null;
    let weatherAnchorEl = null;
    let calendarAnchorEl = null;
    let weatherChipBtnEl = null;
    let weatherChipIconEl = null;
    let calendarChipBtnEl = null;
    let weatherPopoverEl = null;
    let calendarPopoverEl = null;

    function getActiveFlags() {
      const showWeather = !!(unlocked && widgetConfig.weatherEnabled);
      const showCalendar = !!(unlocked && widgetConfig.calendarEnabled);
      return { showWeather, showCalendar, active: showWeather || showCalendar };
    }

    function getWeatherTarget() {
      const saved = readSavedCity();
      if (saved) {
        return {
          mode: "coords",
          cacheKey: `coords:${saved.latitude.toFixed(2)},${saved.longitude.toFixed(2)}`,
          saved
        };
      }
      const defaultCity = (widgetConfig.defaultCity || "").trim();
      if (defaultCity) {
        return {
          mode: "city",
          cacheKey: `city:${defaultCity}`,
          city: defaultCity
        };
      }
      return { mode: "auto", cacheKey: "auto" };
    }

    function buildClockParts(now) {
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      const dateStr = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEKDAYS_FULL[now.getDay()]}`;
      const compactDateStr = `${now.getMonth() + 1}月${now.getDate()}日 · ${WEEKDAYS_FULL[now.getDay()]}`;
      const lunar = getLunarInfo(now);
      return { timeStr, dateStr, compactDateStr, lunar };
    }

    function syncWeatherChip() {
      if (!weatherChipBtnEl || !weatherChipIconEl) return;
      const d = weatherState.data;
      if (d && d.current) {
        const desc = describeWeather(d.current.code, d.current.isDay !== false);
        const tempText = d.current.temp !== null && d.current.temp !== undefined ? ` ${d.current.temp}°` : "";
        weatherChipIconEl.textContent = desc.icon;
        weatherChipBtnEl.title = `${d.city || "当前城市"} · ${desc.text}${tempText}（点击查看详情）`;
        weatherChipBtnEl.setAttribute("aria-label", weatherChipBtnEl.title);
      } else if (weatherState.status === "error") {
        weatherChipIconEl.textContent = "⚠️";
        weatherChipBtnEl.title = `${weatherState.error || "天气加载失败"}（点击重试）`;
        weatherChipBtnEl.setAttribute("aria-label", weatherChipBtnEl.title);
      } else {
        weatherChipIconEl.textContent = "☁️";
        weatherChipBtnEl.title = "正在获取天气...（点击查看）";
        weatherChipBtnEl.setAttribute("aria-label", weatherChipBtnEl.title);
      }
    }

    function closePopovers() {
      if (!openPopover && !cityPickerOpen) return;
      openPopover = null;
      cityPickerOpen = false;
      if (weatherPopoverEl) weatherPopoverEl.hidden = true;
      if (calendarPopoverEl) calendarPopoverEl.hidden = true;
      if (weatherChipBtnEl) weatherChipBtnEl.setAttribute("aria-expanded", "false");
      if (calendarChipBtnEl) calendarChipBtnEl.setAttribute("aria-expanded", "false");
    }

    function togglePopover(target) {
      if (openPopover === target) {
        closePopovers();
        return;
      }
      openPopover = target;
      cityPickerOpen = false;
      if (weatherPopoverEl) weatherPopoverEl.hidden = target !== "weather";
      if (calendarPopoverEl) calendarPopoverEl.hidden = target !== "calendar";
      if (weatherChipBtnEl) weatherChipBtnEl.setAttribute("aria-expanded", String(target === "weather"));
      if (calendarChipBtnEl) calendarChipBtnEl.setAttribute("aria-expanded", String(target === "calendar"));

      if (target === "weather") {
        renderWeatherSection();
        if (!weatherState.data && weatherState.status !== "loading") {
          loadWeather({ force: false });
        }
      } else if (target === "calendar") {
        renderCalendarCard();
      }
    }

    function updateClocks(force = false) {
      const now = new Date();
      const { showCalendar, active } = getActiveFlags();
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      const curDayKey = dateKey(now);
      const needDateUpdate = force || curDayKey !== lastRenderedLunarDayKey;

      if (active) {
        if (bentoTimeEl && (force || timeStr !== lastRenderedTimeStr)) {
          bentoTimeEl.textContent = timeStr;
        }
        if (needDateUpdate && compactDateEl) {
          const { dateStr, compactDateStr, lunar } = buildClockParts(now);
          compactDateEl.textContent = showCalendar ? compactDateStr : dateStr;
          if (calendarChipBtnEl) {
            const tip = lunar.fullText
              ? `${lunar.fullText}${lunar.festival ? " · " + lunar.festival : ""}（点击展开日历）`
              : "点击展开农历日历";
            calendarChipBtnEl.title = tip;
          }
        }
      } else {
        if (classicTimeEl && (force || timeStr !== lastRenderedTimeStr)) {
          classicTimeEl.textContent = timeStr;
        }
        if (needDateUpdate && classicDateEl) {
          classicDateEl.textContent = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEKDAYS_FULL[now.getDay()]}`;
        }
      }

      lastRenderedTimeStr = timeStr;
      if (needDateUpdate) lastRenderedLunarDayKey = curDayKey;

      // 跨午夜仅在日历浮层打开时刷新高亮，未打开时等下次点击再懒渲染
      if (curDayKey !== lastRenderedDayKey) {
        lastRenderedDayKey = curDayKey;
        if (showCalendar && openPopover === "calendar") renderCalendarCard();
      }
    }

    async function loadWeather({ force = false } = {}) {
      const { showWeather } = getActiveFlags();
      if (!showWeather) return;
      const key = getAdminKey ? getAdminKey() : "";
      if (!key) return;

      const target = getWeatherTarget();
      const cached = readWeatherCache(target.cacheKey);
      const isFresh = cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS;

      if (cached && cached.data) {
        weatherState = { status: "ready", data: cached.data, error: "" };
        renderWeatherSection();
        if (!force && isFresh) return;
      } else {
        weatherState = { status: "loading", data: weatherState.data, error: "" };
        renderWeatherSection();
      }

      const seq = ++weatherRequestSeq;
      const params = new URLSearchParams();
      if (target.mode === "coords") {
        params.set("lat", String(target.saved.latitude));
        params.set("lon", String(target.saved.longitude));
        if (target.saved.name) params.set("city", target.saved.name);
        if (target.saved.region) params.set("region", target.saved.region);
      } else if (target.mode === "city") {
        params.set("city", target.city);
      } else {
        params.set("auto", "1");
      }

      try {
        const res = await fetch(`/api/weather?${params.toString()}`, {
          headers: { "X-Admin-Key": key }
        });
        const data = await res.json().catch(() => ({}));
        if (seq !== weatherRequestSeq) return;
        if (!res.ok) {
          throw new Error(data.error || `天气服务返回 ${res.status}`);
        }
        writeWeatherCache(target.cacheKey, data);
        weatherState = { status: "ready", data, error: "" };
        renderWeatherSection();
      } catch (err) {
        if (seq !== weatherRequestSeq) return;
        if (weatherState.data) {
          weatherState = { status: "ready", data: weatherState.data, error: "" };
        } else {
          weatherState = { status: "error", data: null, error: err.message || "天气加载失败" };
        }
        renderWeatherSection();
      }
    }

    async function searchCityList(query) {
      const q = String(query || "").trim();
      const key = getAdminKey ? getAdminKey() : "";
      if (!q || !key) {
        citySearchResults = [];
        citySearchError = "";
        citySearching = false;
        renderCityPickerResults();
        return;
      }

      citySearching = true;
      citySearchError = "";
      renderCityPickerResults();

      try {
        const res = await fetch(`/api/weather?action=search&q=${encodeURIComponent(q)}`, {
          headers: { "X-Admin-Key": key }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "城市搜索失败");
        citySearchResults = Array.isArray(data.results) ? data.results : [];
      } catch (err) {
        citySearchResults = [];
        citySearchError = err.message || "搜索失败";
      } finally {
        citySearching = false;
        renderCityPickerResults();
      }
    }

    function renderCityPickerResults() {
      const listEl = bentoSlot.querySelector("#weather-city-results");
      if (!listEl) return;

      if (citySearching) {
        listEl.innerHTML = `<div class="city-picker-hint">正在搜索城市...</div>`;
        return;
      }
      if (citySearchError) {
        listEl.innerHTML = `<div class="city-picker-hint error">${escapeHtml(citySearchError)}</div>`;
        return;
      }
      if (citySearchResults.length === 0) {
        const inputEl = bentoSlot.querySelector("#weather-city-input");
        const hasVal = inputEl && inputEl.value.trim().length > 0;
        listEl.innerHTML = `<div class="city-picker-hint">${hasVal ? "未找到匹配城市，请换个关键词试试" : "输入城市名（如 上海、杭州、Tokyo）快速切换"}</div>`;
        return;
      }

      listEl.innerHTML = "";
      citySearchResults.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "city-result-item";
        const sub = [item.admin1, item.country].filter(Boolean).join(" · ");
        btn.innerHTML = `
          <span class="city-result-name">${escapeHtml(item.name)}</span>
          <span class="city-result-sub">${escapeHtml(sub)}</span>
        `;
        btn.addEventListener("click", () => {
          saveUserCity({
            name: item.name,
            region: item.admin1 || item.country || "",
            latitude: item.latitude,
            longitude: item.longitude
          });
          cityPickerOpen = false;
          citySearchResults = [];
          renderWeatherSection();
          loadWeather({ force: true });
        });
        listEl.appendChild(btn);
      });
    }

    function renderWeatherSection() {
      syncWeatherChip();
      const slot = bentoSlot.querySelector("#bento-weather-slot");
      if (!slot) return;

      const { showWeather } = getActiveFlags();
      if (!showWeather) {
        slot.style.display = "none";
        slot.innerHTML = "";
        return;
      }

      if (openPopover !== "weather") return;

      slot.style.display = "block";
      const d = weatherState.data;
      const savedCity = readSavedCity();

      if (weatherState.status === "loading" && !d) {
        slot.innerHTML = `
          <div class="weather-placeholder">
            <span>☁️ 正在获取实时天气与未来 3 天预报...</span>
          </div>
        `;
        return;
      }

      if (weatherState.status === "error" && !d) {
        slot.innerHTML = `
          <div class="weather-placeholder">
            <span>⚠️ ${escapeHtml(weatherState.error || "天气加载失败")}</span>
            <button type="button" class="bento-mini-btn" id="weather-retry-btn">重试</button>
          </div>
        `;
        const retryBtn = slot.querySelector("#weather-retry-btn");
        if (retryBtn) retryBtn.addEventListener("click", () => loadWeather({ force: true }));
        return;
      }

      if (!d) return;

      const cur = d.current || {};
      const desc = describeWeather(cur.code, cur.isDay !== false);
      const todayMin = d.today && d.today.min !== null ? `${d.today.min}°` : "--";
      const todayMax = d.today && d.today.max !== null ? `${d.today.max}°` : "--";
      const tempText = cur.temp !== null && cur.temp !== undefined ? `${cur.temp}°` : "--";
      const forecastList = Array.isArray(d.forecast) ? d.forecast.slice(0, 3) : [];

      slot.innerHTML = `
        <div class="weather-main-row">
          <div class="weather-now">
            <span class="weather-icon" aria-hidden="true">${desc.icon}</span>
            <span class="weather-temp">${escapeHtml(tempText)}</span>
            <div class="weather-desc-col">
              <div class="weather-desc-text">${escapeHtml(desc.text)}</div>
              <div class="weather-hl">今日 ${escapeHtml(todayMin)} / ${escapeHtml(todayMax)}</div>
            </div>
          </div>
          <div class="weather-actions">
            <button type="button" class="weather-city-btn" id="weather-city-toggle" title="切换城市">
              <span>📍</span>
              <span>${escapeHtml(d.city || "未知城市")}</span>
              <span class="weather-caret">▾</span>
            </button>
            <button type="button" class="bento-icon-btn" id="weather-refresh-btn" title="刷新天气">↻</button>
          </div>
        </div>
        <div class="weather-metrics">
          <span>体感 ${cur.feelsLike !== null && cur.feelsLike !== undefined ? `${cur.feelsLike}°` : "--"}</span>
          <span>湿度 ${cur.humidity !== null && cur.humidity !== undefined ? `${cur.humidity}%` : "--"}</span>
          <span>风速 ${cur.windSpeed !== null && cur.windSpeed !== undefined ? `${cur.windSpeed} km/h` : "--"}</span>
        </div>
        ${
          forecastList.length > 0
            ? `<div class="weather-forecast-grid">
                ${forecastList
                  .map((item, idx) => {
                    const fDesc = describeWeather(item.code, true);
                    const minT = item.min !== null && item.min !== undefined ? `${item.min}°` : "--";
                    const maxT = item.max !== null && item.max !== undefined ? `${item.max}°` : "--";
                    return `
                      <div class="forecast-item" title="${escapeHtml(item.date)} ${escapeHtml(fDesc.text)}">
                        <span class="forecast-day">${escapeHtml(formatForecastDay(item.date, idx))}</span>
                        <span class="forecast-icon">${fDesc.icon}</span>
                        <span class="forecast-range">${escapeHtml(minT)} ~ ${escapeHtml(maxT)}</span>
                      </div>
                    `;
                  })
                  .join("")}
              </div>`
            : ""
        }
        ${
          cityPickerOpen
            ? `<div class="weather-city-picker" id="weather-city-picker">
                <div class="city-picker-bar">
                  <input type="text" class="city-picker-input" id="weather-city-input" placeholder="输入城市名搜索..." autocomplete="off" />
                  <button type="button" class="bento-mini-btn" id="weather-auto-btn" title="恢复默认/自动定位">${savedCity ? "恢复默认" : "自动定位"}</button>
                  <button type="button" class="bento-mini-btn" id="weather-picker-close" title="关闭">✕</button>
                </div>
                <div class="city-picker-results" id="weather-city-results"></div>
              </div>`
            : ""
        }
      `;

      slot.querySelector("#weather-city-toggle").addEventListener("click", () => {
        cityPickerOpen = !cityPickerOpen;
        citySearchResults = [];
        citySearchError = "";
        renderWeatherSection();
        if (cityPickerOpen) {
          const inp = slot.querySelector("#weather-city-input");
          if (inp) inp.focus();
          renderCityPickerResults();
        }
      });

      slot.querySelector("#weather-refresh-btn").addEventListener("click", () => {
        loadWeather({ force: true });
      });

      if (cityPickerOpen) {
        const inp = slot.querySelector("#weather-city-input");
        const autoBtn = slot.querySelector("#weather-auto-btn");
        const closeBtn = slot.querySelector("#weather-picker-close");

        renderCityPickerResults();

        inp.addEventListener("input", () => {
          clearTimeout(citySearchTimer);
          const val = inp.value.trim();
          if (!val) {
            citySearchResults = [];
            citySearchError = "";
            renderCityPickerResults();
            return;
          }
          citySearchTimer = setTimeout(() => searchCityList(val), 320);
        });

        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            clearTimeout(citySearchTimer);
            searchCityList(inp.value.trim());
          } else if (e.key === "Escape") {
            e.stopPropagation();
            cityPickerOpen = false;
            renderWeatherSection();
          }
        });

        autoBtn.addEventListener("click", () => {
          saveUserCity(null);
          cityPickerOpen = false;
          citySearchResults = [];
          renderWeatherSection();
          loadWeather({ force: true });
        });

        closeBtn.addEventListener("click", () => {
          cityPickerOpen = false;
          renderWeatherSection();
        });
      }
    }

    function renderCalendarCard() {
      const card = bentoSlot.querySelector("#bento-calendar-card");
      if (!card) return;

      const today = new Date();
      const firstOfMonth = new Date(viewYear, viewMonth, 1);
      // 周一为每周第一列：Mon=0 ... Sun=6
      const startOffset = (firstOfMonth.getDay() + 6) % 7;
      const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);

      const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
      const isSelectingToday = sameDay(selectedDate, today);

      const cells = [];
      for (let i = 0; i < 42; i++) {
        const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        const inMonth = cellDate.getMonth() === viewMonth;
        const isToday = sameDay(cellDate, today);
        const isSelected = sameDay(cellDate, selectedDate);
        const dayOfWeek = cellDate.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const lunar = getLunarInfo(cellDate);

        const classes = ["cal-cell"];
        if (!inMonth) classes.push("other-month");
        if (isWeekend) classes.push("weekend");
        if (isToday) classes.push("is-today");
        if (isSelected) classes.push("is-selected");
        if (lunar.festival) classes.push("is-festival");
        else if (lunar.dayNum === 1) classes.push("is-lunar-first");

        cells.push({
          date: cellDate,
          className: classes.join(" "),
          solarDay: cellDate.getDate(),
          subText: lunar.shortLabel,
          title: `${cellDate.getFullYear()}年${cellDate.getMonth() + 1}月${cellDate.getDate()}日 ${WEEKDAYS_FULL[dayOfWeek]} ${lunar.fullText}${lunar.festival ? " · " + lunar.festival : ""}`
        });
      }

      const selLunar = getLunarInfo(selectedDate);
      const selSummary = `${selectedDate.getMonth() + 1}月${selectedDate.getDate()}日 ${WEEKDAYS_FULL[selectedDate.getDay()]}${selLunar.fullText ? " · " + selLunar.fullText : ""}`;

      card.innerHTML = `
        <div class="cal-header">
          <div class="cal-title-wrap">
            <span class="cal-ym">${viewYear} 年 ${viewMonth + 1} 月</span>
            ${selLunar.yearName ? `<span class="cal-ganzhi">${escapeHtml(selLunar.yearName)}年</span>` : ""}
          </div>
          <div class="cal-nav">
            <button type="button" class="bento-icon-btn" id="cal-prev-btn" title="上个月">‹</button>
            <button type="button" class="bento-mini-btn${isCurrentMonth && isSelectingToday ? " muted" : ""}" id="cal-today-btn" title="回到今天">今</button>
            <button type="button" class="bento-icon-btn" id="cal-next-btn" title="下个月">›</button>
          </div>
        </div>
        <div class="cal-weekdays">
          <span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span class="weekend">六</span><span class="weekend">日</span>
        </div>
        <div class="cal-grid" id="cal-grid-slot"></div>
        <div class="cal-footer">
          <span class="cal-selected-info">${escapeHtml(selSummary)}</span>
          ${selLunar.festival ? `<span class="bento-fest-pill">${escapeHtml(selLunar.festival)}</span>` : ""}
        </div>
      `;

      const gridSlot = card.querySelector("#cal-grid-slot");
      cells.forEach((cell) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = cell.className;
        btn.title = cell.title;
        btn.innerHTML = `
          <span class="cal-solar">${cell.solarDay}</span>
          <span class="cal-lunar">${escapeHtml(cell.subText)}</span>
        `;
        btn.addEventListener("click", () => {
          selectedDate = cell.date;
          viewYear = cell.date.getFullYear();
          viewMonth = cell.date.getMonth();
          renderCalendarCard();
        });
        gridSlot.appendChild(btn);
      });

      card.querySelector("#cal-prev-btn").addEventListener("click", () => {
        const d = new Date(viewYear, viewMonth - 1, 1);
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();
        renderCalendarCard();
      });

      card.querySelector("#cal-next-btn").addEventListener("click", () => {
        const d = new Date(viewYear, viewMonth + 1, 1);
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();
        renderCalendarCard();
      });

      card.querySelector("#cal-today-btn").addEventListener("click", () => {
        const now = new Date();
        viewYear = now.getFullYear();
        viewMonth = now.getMonth();
        selectedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        renderCalendarCard();
      });
    }

    function renderShell() {
      const { showWeather, showCalendar, active } = getActiveFlags();
      openPopover = null;
      cityPickerOpen = false;

      if (!active) {
        bentoTimeEl = null;
        compactDateEl = null;
        weatherAnchorEl = null;
        calendarAnchorEl = null;
        weatherChipBtnEl = null;
        weatherChipIconEl = null;
        calendarChipBtnEl = null;
        weatherPopoverEl = null;
        calendarPopoverEl = null;
        bentoSlot.style.display = "none";
        bentoSlot.className = "compact-hero";
        bentoSlot.innerHTML = "";
        if (heroClassicEl) heroClassicEl.style.display = "";
        updateClocks(true);
        return;
      }

      if (heroClassicEl) heroClassicEl.style.display = "none";
      bentoSlot.style.display = "flex";
      bentoSlot.className = "compact-hero";

      const now = new Date();
      const { timeStr, dateStr, compactDateStr, lunar } = buildClockParts(now);
      const calTip = lunar.fullText
        ? `${lunar.fullText}${lunar.festival ? " · " + lunar.festival : ""}（点击展开日历）`
        : "点击展开农历日历";

      bentoSlot.innerHTML = `
        <div class="compact-time-row">
          <div class="compact-clock-time" id="bento-clock-time">${escapeHtml(timeStr)}</div>
          ${
            showWeather
              ? `<div class="widget-anchor weather-anchor" id="weather-anchor">
                  <button type="button" class="weather-chip" id="weather-chip-btn" aria-expanded="false" aria-haspopup="dialog" title="正在获取天气...">
                    <span class="weather-chip-icon" id="weather-chip-icon" aria-hidden="true">☁️</span>
                  </button>
                  <div class="widget-popover weather-popover" id="weather-popover" role="dialog" aria-label="天气详情" hidden>
                    <div id="bento-weather-slot"></div>
                  </div>
                </div>`
              : ""
          }
        </div>
        <div class="compact-sub-row">
          ${
            showCalendar
              ? `<div class="widget-anchor" id="calendar-anchor">
                  <button type="button" class="calendar-chip" id="calendar-chip-btn" aria-expanded="false" aria-haspopup="dialog" title="${escapeHtml(calTip)}">
                    <span class="calendar-chip-icon" aria-hidden="true">📅</span>
                    <span id="compact-date-text">${escapeHtml(compactDateStr)}</span>
                  </button>
                  <div class="widget-popover calendar-popover" id="calendar-popover" role="dialog" aria-label="农历日历" hidden>
                    <div class="bento-calendar-card" id="bento-calendar-card"></div>
                  </div>
                </div>`
              : `<div class="clock-date compact-plain-date" id="compact-date-text">${escapeHtml(dateStr)}</div>`
          }
        </div>
      `;

      bentoTimeEl = bentoSlot.querySelector("#bento-clock-time");
      compactDateEl = bentoSlot.querySelector("#compact-date-text");
      weatherAnchorEl = bentoSlot.querySelector("#weather-anchor");
      calendarAnchorEl = bentoSlot.querySelector("#calendar-anchor");
      weatherChipBtnEl = bentoSlot.querySelector("#weather-chip-btn");
      weatherChipIconEl = bentoSlot.querySelector("#weather-chip-icon");
      calendarChipBtnEl = bentoSlot.querySelector("#calendar-chip-btn");
      weatherPopoverEl = bentoSlot.querySelector("#weather-popover");
      calendarPopoverEl = bentoSlot.querySelector("#calendar-popover");

      lastRenderedTimeStr = timeStr;
      lastRenderedLunarDayKey = dateKey(now);

      if (weatherChipBtnEl) {
        weatherChipBtnEl.addEventListener("click", (e) => {
          e.stopPropagation();
          togglePopover("weather");
        });
      }
      if (weatherPopoverEl) {
        weatherPopoverEl.addEventListener("click", (e) => e.stopPropagation());
      }
      if (calendarChipBtnEl) {
        calendarChipBtnEl.addEventListener("click", (e) => {
          e.stopPropagation();
          togglePopover("calendar");
        });
      }
      if (calendarPopoverEl) {
        calendarPopoverEl.addEventListener("click", (e) => e.stopPropagation());
      }

      if (showWeather) {
        syncWeatherChip();
        loadWeather({ force: false });
      }
    }

    function sync(state) {
      const nextUnlocked = !!(state && state.unlocked);
      const nextWidgets = (state && state.widgets) || {};
      const prevWeatherOn = unlocked && widgetConfig.weatherEnabled;
      const prevCity = widgetConfig.defaultCity || "";

      unlocked = nextUnlocked;
      widgetConfig = {
        weatherEnabled: !!nextWidgets.weatherEnabled,
        calendarEnabled: !!nextWidgets.calendarEnabled,
        defaultCity: typeof nextWidgets.defaultCity === "string" ? nextWidgets.defaultCity.trim() : ""
      };

      if (!unlocked) {
        weatherState = { status: "idle", data: null, error: "" };
      } else if (prevWeatherOn && prevCity !== widgetConfig.defaultCity && !readSavedCity()) {
        weatherState = { status: "idle", data: null, error: "" };
      }

      renderShell();
    }

    function syncClockTimer() {
      if (document.hidden) {
        if (clockTimer) {
          clearInterval(clockTimer);
          clockTimer = null;
        }
        return;
      }
      updateClocks(false);
      if (!clockTimer) {
        clockTimer = setInterval(() => updateClocks(false), 1000);
      }
    }

    document.addEventListener("click", (e) => {
      if (!openPopover || !e.target.isConnected) return;
      const activeAnchor = openPopover === "weather" ? weatherAnchorEl : calendarAnchorEl;
      if (activeAnchor && !activeAnchor.contains(e.target)) {
        closePopovers();
      }
    });

    // 统一驱动时钟（页面隐藏时自动暂停，切回时立即刷新）
    updateClocks(true);
    syncClockTimer();
    document.addEventListener("visibilitychange", syncClockTimer);

    return {
      sync,
      isCityPickerOpen() {
        return cityPickerOpen;
      },
      closeCityPicker() {
        if (!cityPickerOpen) return;
        cityPickerOpen = false;
        renderWeatherSection();
      },
      isPopoverOpen() {
        return !!openPopover;
      },
      closePopovers
    };
  }

  global.createNavWidgets = createNavWidgets;
})(window);
