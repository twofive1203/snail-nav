(function (global) {
  const CITY_STORAGE_KEY = "nebula_weather_city_v1";
  const WEATHER_CACHE_KEY = "nebula_weather_cache_v1";
  const WIDGETS_STATE_KEY = "nebula_widgets_state_cache_v1";
  const POMODORO_STATS_KEY = "nebula_pomodoro_stats_v1";
  const CACHE_TTL_MS = 15 * 60 * 1000;
  const NOTE_SAVE_DEBOUNCE_MS = 600;
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const CUSTOM_COUNTDOWN_PRIORITY_DAYS = 30;
  const POMO_MODES = {
    focus: { label: "专注", defaultMinutes: 25 },
    short: { label: "短休", defaultMinutes: 5 },
    long: { label: "长休", defaultMinutes: 15 }
  };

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

  function makeId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function parseIsoDate(str) {
    if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
    const [y, m, d] = str.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function diffDays(fromDate, toDate) {
    const a = Date.UTC(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
    const b = Date.UTC(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
    return Math.round((b - a) / MS_PER_DAY);
  }

  function resolveCountdownDate(dateStr, repeat, today) {
    const base = parseIsoDate(dateStr);
    if (!base) return null;
    if (repeat !== "yearly") return base;
    const m = base.getMonth();
    const d = base.getDate();
    const buildInYear = (year) => {
      const candidate = new Date(year, m, d);
      // 2月29日在平年顺延回2月28日
      if (m === 1 && d === 29 && candidate.getMonth() !== 1) {
        return new Date(year, 1, 28);
      }
      return candidate;
    };
    let next = buildInYear(today.getFullYear());
    if (diffDays(today, next) < 0) {
      next = buildInYear(today.getFullYear() + 1);
    }
    return next;
  }

  function formatLunarLabel(monthNum, dayNum, isLeap = false) {
    const m = LUNAR_MONTHS[monthNum] || `${monthNum}月`;
    const d = LUNAR_DAYS[dayNum] || `${dayNum}日`;
    return `农历${isLeap ? "闰" : ""}${m}${d}`;
  }

  function resolveNextLunarDate(monthNum, dayNum, isLeap, today) {
    const m = Math.round(Number(monthNum));
    const d = Math.round(Number(dayNum));
    if (m < 1 || m > 12 || d < 1 || d > 30) return null;
    const base = startOfDay(today);

    const findMatch = (matchLeap) => {
      for (let i = 0; i <= 400; i++) {
        const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
        const info = getLunarBase(cur);
        if (!info.monthNum || !info.dayNum) continue;
        if (matchLeap ? !info.isLeap : info.isLeap) continue;
        if (info.monthNum !== m) continue;
        if (info.dayNum === d) return cur;
        // 农历小月无三十时，自动对应廿九
        if (d === 30 && info.dayNum === 29) {
          const nextDay = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
          const nextInfo = getLunarBase(nextDay);
          if (nextInfo.dayNum === 1) return cur;
        }
      }
      return null;
    };

    const exact = findMatch(!!isLeap);
    if (exact) return exact;
    return isLeap ? findMatch(false) : null;
  }

  function getUpcomingFestivals(today, limit = 5) {
    const results = [];
    const seen = new Set();
    const base = startOfDay(today);
    for (let i = 0; i <= 366; i++) {
      const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      const info = getLunarInfo(cur);
      if (info.festival && !seen.has(info.festival)) {
        seen.add(info.festival);
        results.push({
          id: `fest_${info.festival}`,
          title: info.festival,
          date: dateKey(cur),
          targetDate: cur,
          daysLeft: i,
          isFestival: true,
          repeat: "yearly"
        });
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  function readLocalWidgetsState() {
    try {
      const raw = localStorage.getItem(WIDGETS_STATE_KEY);
      if (!raw) return { todos: [], note: "", countdowns: [], updatedAt: 0 };
      const parsed = JSON.parse(raw);
      return {
        todos: Array.isArray(parsed.todos) ? parsed.todos : [],
        note: typeof parsed.note === "string" ? parsed.note : "",
        countdowns: Array.isArray(parsed.countdowns) ? parsed.countdowns : [],
        updatedAt: Number(parsed.updatedAt) || 0
      };
    } catch {
      return { todos: [], note: "", countdowns: [], updatedAt: 0 };
    }
  }

  function writeLocalWidgetsState(state) {
    try {
      localStorage.setItem(WIDGETS_STATE_KEY, JSON.stringify(state));
    } catch {
      // 忽略存储限制
    }
  }

  function readPomodoroStats(todayKey) {
    try {
      const raw = localStorage.getItem(POMODORO_STATS_KEY);
      if (!raw) return { dayKey: todayKey, count: 0 };
      const parsed = JSON.parse(raw);
      if (parsed && parsed.dayKey === todayKey) {
        return { dayKey: todayKey, count: Math.max(0, Number(parsed.count) || 0) };
      }
    } catch {
      // 忽略损坏缓存
    }
    return { dayKey: todayKey, count: 0 };
  }

  function writePomodoroStats(stats) {
    try {
      localStorage.setItem(POMODORO_STATS_KEY, JSON.stringify(stats));
    } catch {
      // 忽略存储限制
    }
  }

  function playChime() {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.6);
      });
    } catch {
      // 忽略音频限制
    }
  }

  function formatMmSs(totalSeconds) {
    const s = Math.max(0, Math.ceil(totalSeconds));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${pad(mm)}:${pad(ss)}`;
  }

  function createNavWidgets(options) {
    const { bentoSlot, heroClassicEl, classicTimeEl, classicDateEl, getAdminKey } = options;

    let unlocked = false;
    let widgetConfig = {
      weatherEnabled: false,
      calendarEnabled: false,
      countdownEnabled: false,
      todoEnabled: false,
      pomodoroEnabled: false,
      defaultCity: ""
    };
    let weatherState = { status: "idle", data: null, error: "" };
    let openPopover = null; // null | "weather" | "calendar" | "countdown" | "todo" | "pomodoro"
    let cityPickerOpen = false;
    let citySearchResults = [];
    let citySearching = false;
    let citySearchError = "";
    let citySearchTimer = null;
    let weatherRequestSeq = 0;

    // 个人组件云同步状态（待办 / 便签 / 自定义倒计时）
    let widgetsState = readLocalWidgetsState();
    let syncStatus = "idle"; // idle | loading | saving | synced | local | error
    let stateSaveTimer = null;
    let stateLoadedForKey = "";
    let todoActiveTab = "todo"; // todo | note
    let countdownFormOpen = false;
    let countdownFormCalendar = "lunar"; // solar | lunar (默认农历方便记生日)
    let cachedFestivalsDayKey = "";
    let cachedFestivals = [];

    // 番茄钟状态（纯前端）
    const todayInit = new Date();
    const todayKeyInit = dateKey(todayInit);
    let pomoMode = "focus"; // focus | short | long
    let pomoCustomMinutes = { focus: 25, short: 5, long: 15 };
    let pomoRunning = false;
    let pomoRemainingSec = 25 * 60;
    let pomoEndAt = 0;
    let pomoFinishedBanner = "";
    let pomoStats = readPomodoroStats(todayKeyInit);

    let viewYear = todayInit.getFullYear();
    let viewMonth = todayInit.getMonth();
    let selectedDate = new Date(todayInit.getFullYear(), todayInit.getMonth(), todayInit.getDate());
    let lastRenderedDayKey = todayKeyInit;
    let lastRenderedTimeStr = "";
    let lastRenderedLunarDayKey = "";
    let clockTimer = null;

    let bentoTimeEl = null;
    let compactDateEl = null;
    let weatherAnchorEl = null;
    let calendarAnchorEl = null;
    let countdownAnchorEl = null;
    let todoAnchorEl = null;
    let pomodoroAnchorEl = null;
    let weatherChipBtnEl = null;
    let weatherChipIconEl = null;
    let calendarChipBtnEl = null;
    let countdownChipBtnEl = null;
    let countdownChipTextEl = null;
    let todoChipBtnEl = null;
    let todoChipTextEl = null;
    let pomodoroChipBtnEl = null;
    let pomodoroChipTextEl = null;
    let weatherPopoverEl = null;
    let calendarPopoverEl = null;
    let countdownPopoverEl = null;
    let todoPopoverEl = null;
    let pomodoroPopoverEl = null;

    function getActiveFlags() {
      const showWeather = !!(unlocked && widgetConfig.weatherEnabled);
      const showCalendar = !!(unlocked && widgetConfig.calendarEnabled);
      const showCountdown = !!(unlocked && widgetConfig.countdownEnabled);
      const showTodo = !!(unlocked && widgetConfig.todoEnabled);
      const showPomodoro = !!(unlocked && widgetConfig.pomodoroEnabled);
      return {
        showWeather,
        showCalendar,
        showCountdown,
        showTodo,
        showPomodoro,
        active: showWeather || showCalendar || showCountdown || showTodo || showPomodoro
      };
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
      countdownFormOpen = false;
      if (weatherPopoverEl) weatherPopoverEl.hidden = true;
      if (calendarPopoverEl) calendarPopoverEl.hidden = true;
      if (countdownPopoverEl) countdownPopoverEl.hidden = true;
      if (todoPopoverEl) todoPopoverEl.hidden = true;
      if (pomodoroPopoverEl) pomodoroPopoverEl.hidden = true;
      if (weatherChipBtnEl) weatherChipBtnEl.setAttribute("aria-expanded", "false");
      if (calendarChipBtnEl) calendarChipBtnEl.setAttribute("aria-expanded", "false");
      if (countdownChipBtnEl) countdownChipBtnEl.setAttribute("aria-expanded", "false");
      if (todoChipBtnEl) todoChipBtnEl.setAttribute("aria-expanded", "false");
      if (pomodoroChipBtnEl) pomodoroChipBtnEl.setAttribute("aria-expanded", "false");
    }

    function togglePopover(target) {
      if (openPopover === target) {
        closePopovers();
        return;
      }
      openPopover = target;
      cityPickerOpen = false;
      countdownFormOpen = false;
      if (weatherPopoverEl) weatherPopoverEl.hidden = target !== "weather";
      if (calendarPopoverEl) calendarPopoverEl.hidden = target !== "calendar";
      if (countdownPopoverEl) countdownPopoverEl.hidden = target !== "countdown";
      if (todoPopoverEl) todoPopoverEl.hidden = target !== "todo";
      if (pomodoroPopoverEl) pomodoroPopoverEl.hidden = target !== "pomodoro";
      if (weatherChipBtnEl) weatherChipBtnEl.setAttribute("aria-expanded", String(target === "weather"));
      if (calendarChipBtnEl) calendarChipBtnEl.setAttribute("aria-expanded", String(target === "calendar"));
      if (countdownChipBtnEl) countdownChipBtnEl.setAttribute("aria-expanded", String(target === "countdown"));
      if (todoChipBtnEl) todoChipBtnEl.setAttribute("aria-expanded", String(target === "todo"));
      if (pomodoroChipBtnEl) pomodoroChipBtnEl.setAttribute("aria-expanded", String(target === "pomodoro"));

      if (target === "weather") {
        renderWeatherSection();
        if (!weatherState.data && weatherState.status !== "loading") {
          loadWeather({ force: false });
        }
      } else if (target === "calendar") {
        renderCalendarCard();
      } else if (target === "countdown") {
        renderCountdownCard();
      } else if (target === "todo") {
        renderTodoCard();
      } else if (target === "pomodoro") {
        renderPomodoroCard();
      }
    }

    function updateClocks(force = false) {
      const now = new Date();
      const { showCalendar, showCountdown, showPomodoro, active } = getActiveFlags();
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
        if (showPomodoro && pomoRunning) {
          tickPomodoro();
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

      // 跨午夜刷新日期相关缓存与已打开的浮层
      if (curDayKey !== lastRenderedDayKey) {
        lastRenderedDayKey = curDayKey;
        pomoStats = readPomodoroStats(curDayKey);
        if (showCalendar && openPopover === "calendar") renderCalendarCard();
        if (showCountdown) {
          syncCountdownChip();
          if (openPopover === "countdown") renderCountdownCard();
        }
        if (showPomodoro && openPopover === "pomodoro") renderPomodoroCard();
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

    function syncSaveStatusLabel() {
      const el = bentoSlot.querySelector("#todo-sync-status");
      if (!el) return;
      const map = {
        idle: "",
        loading: "同步中...",
        saving: "保存中...",
        synced: "已同步",
        local: "本地已存",
        error: "仅本地保存"
      };
      el.textContent = map[syncStatus] || "";
      el.className = `widget-sync-tag is-${syncStatus}`;
    }

    async function loadWidgetsState() {
      const key = getAdminKey ? getAdminKey() : "";
      if (!unlocked || !key) return;
      if (!widgetConfig.countdownEnabled && !widgetConfig.todoEnabled) return;
      if (stateLoadedForKey === key && syncStatus !== "error") return;

      syncStatus = "loading";
      syncSaveStatusLabel();

      try {
        const res = await fetch("/api/widgets-state", {
          cache: "no-store",
          headers: { "X-Admin-Key": key }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        stateLoadedForKey = key;
        const remoteUpdated = Number(data.updatedAt) || 0;
        const localUpdated = Number(widgetsState.updatedAt) || 0;

        if (data.storage === "kv" && remoteUpdated >= localUpdated) {
          widgetsState = {
            todos: Array.isArray(data.todos) ? data.todos : [],
            note: typeof data.note === "string" ? data.note : "",
            countdowns: Array.isArray(data.countdowns) ? data.countdowns : [],
            updatedAt: remoteUpdated
          };
          writeLocalWidgetsState(widgetsState);
          syncStatus = "synced";
        } else if (data.storage === "local") {
          syncStatus = "local";
        } else {
          syncStatus = "synced";
        }
      } catch {
        syncStatus = "error";
      }

      syncCountdownChip();
      syncTodoChip();
      syncSaveStatusLabel();
      if (openPopover === "countdown") renderCountdownCard();
      if (openPopover === "todo") renderTodoCard();
    }

    async function pushWidgetsState() {
      const key = getAdminKey ? getAdminKey() : "";
      if (!unlocked || !key) {
        syncStatus = "local";
        syncSaveStatusLabel();
        return;
      }

      syncStatus = "saving";
      syncSaveStatusLabel();

      try {
        const res = await fetch("/api/widgets-state", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-Admin-Key": key
          },
          body: JSON.stringify(widgetsState)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        if (data.data && Number(data.data.updatedAt)) {
          widgetsState.updatedAt = Number(data.data.updatedAt);
          writeLocalWidgetsState(widgetsState);
        }
        syncStatus = "synced";
      } catch {
        syncStatus = "error";
      }
      syncSaveStatusLabel();
    }

    function scheduleSaveWidgetsState(immediate = false) {
      widgetsState.updatedAt = Date.now();
      writeLocalWidgetsState(widgetsState);
      clearTimeout(stateSaveTimer);
      if (immediate) {
        pushWidgetsState();
      } else {
        syncStatus = "saving";
        syncSaveStatusLabel();
        stateSaveTimer = setTimeout(() => {
          pushWidgetsState();
        }, NOTE_SAVE_DEBOUNCE_MS);
      }
    }

    // ==================== 倒计时 / 纪念日 ====================
    function getFestivalsForToday(today) {
      const key = dateKey(today);
      if (cachedFestivalsDayKey !== key) {
        cachedFestivalsDayKey = key;
        cachedFestivals = getUpcomingFestivals(today, 6);
      }
      return cachedFestivals;
    }

    function getCustomCountdownItems(today) {
      const list = Array.isArray(widgetsState.countdowns) ? widgetsState.countdowns : [];
      return list
        .map((item) => {
          const isLunar = item.calendar === "lunar";
          const targetDate = isLunar
            ? resolveNextLunarDate(item.lunarMonth, item.lunarDay, !!item.lunarLeap, today)
            : resolveCountdownDate(item.date, item.repeat, today);
          if (!targetDate) return null;
          const daysLeft = diffDays(today, targetDate);
          return {
            ...item,
            calendar: isLunar ? "lunar" : "solar",
            pinned: !!item.pinned,
            targetDate,
            daysLeft,
            isFestival: false
          };
        })
        .filter(Boolean);
    }

    function pickCountdownForChip(today) {
      const customAll = getCustomCountdownItems(today);
      // 1. 手动置顶的自定义倒计时始终优先（支持已过纪念日正计时）
      const pinned = customAll.find((item) => item.pinned);
      if (pinned) return pinned;

      const customUpcoming = customAll
        .filter((item) => item.daysLeft >= 0)
        .sort((a, b) => a.daysLeft - b.daysLeft);
      const nearestCustom = customUpcoming[0] || null;
      const nearestFest = getFestivalsForToday(today)[0] || null;

      // 2. 自定义倒计时进入 30 天内时优先显示自定义
      if (nearestCustom && nearestCustom.daysLeft <= CUSTOM_COUNTDOWN_PRIORITY_DAYS) {
        return nearestCustom;
      }

      // 3. 否则在较远的自定义倒计时与近期节日之间取更近的（同天优先自定义）
      if (nearestCustom && nearestFest) {
        return nearestCustom.daysLeft <= nearestFest.daysLeft ? nearestCustom : nearestFest;
      }
      return nearestCustom || nearestFest || null;
    }

    function syncCountdownChip() {
      if (!countdownChipTextEl || !countdownChipBtnEl) return;
      const today = startOfDay(new Date());
      const top = pickCountdownForChip(today);

      if (!top) {
        countdownChipBtnEl.classList.remove("is-today");
        countdownChipTextEl.textContent = "倒计时";
        countdownChipBtnEl.title = "点击查看倒计时与纪念日";
        return;
      }
      countdownChipBtnEl.classList.toggle("is-today", top.daysLeft === 0);
      let label;
      if (top.daysLeft === 0) {
        label = `今天 · ${top.title}`;
      } else if (top.daysLeft > 0) {
        label = `距${top.title} ${top.daysLeft}天`;
      } else {
        label = `${top.title} 已${Math.abs(top.daysLeft)}天`;
      }
      const pinNote = top.pinned ? " · 已置顶" : "";
      countdownChipTextEl.textContent = label;
      countdownChipBtnEl.title = `${label}（${dateKey(top.targetDate)}${pinNote}，点击展开）`;
    }

    function formatCountdownBadge(daysLeft) {
      if (daysLeft === 0) return { text: "今天", cls: "is-today" };
      if (daysLeft > 0) return { text: `${daysLeft} 天`, cls: "" };
      return { text: `已过 ${Math.abs(daysLeft)} 天`, cls: "is-past" };
    }

    function renderCountdownCard(preservedDraft = null) {
      const card = bentoSlot.querySelector("#bento-countdown-card");
      if (!card) return;
      const today = startOfDay(new Date());
      const todayLunar = getLunarBase(today);
      const draftTitle = preservedDraft && typeof preservedDraft.title === "string"
        ? preservedDraft.title
        : "";
      const defaultLunarMonth = (preservedDraft && preservedDraft.lunarMonth) || todayLunar.monthNum || 1;
      const defaultLunarDay = (preservedDraft && preservedDraft.lunarDay) || todayLunar.dayNum || 1;
      const defaultLunarLeap = !!(preservedDraft && preservedDraft.lunarLeap);
      const defaultSolarDate = (preservedDraft && preservedDraft.date) || dateKey(today);

      const customItems = getCustomCountdownItems(today).sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const aUp = a.daysLeft >= 0;
        const bUp = b.daysLeft >= 0;
        if (aUp !== bUp) return aUp ? -1 : 1;
        if (aUp) return a.daysLeft - b.daysLeft;
        return b.daysLeft - a.daysLeft;
      });
      const festivals = getFestivalsForToday(today).slice(0, 4);

      const lunarMonthOptions = [];
      for (let m = 1; m <= 12; m++) {
        lunarMonthOptions.push(
          `<option value="${m}"${m === defaultLunarMonth ? " selected" : ""}>${LUNAR_MONTHS[m]}</option>`
        );
      }
      const lunarDayOptions = [];
      for (let d = 1; d <= 30; d++) {
        lunarDayOptions.push(
          `<option value="${d}"${d === defaultLunarDay ? " selected" : ""}>${LUNAR_DAYS[d]}</option>`
        );
      }

      card.innerHTML = `
        <div class="widget-card-header">
          <span class="widget-card-title">⏳ 倒计时 &amp; 纪念日</span>
          <button type="button" class="bento-mini-btn" id="cd-toggle-form">${countdownFormOpen ? "收起" : "+ 添加"}</button>
        </div>
        ${
          countdownFormOpen
            ? `<form class="cd-form" id="cd-add-form">
                <div class="cd-form-top">
                  <div class="widget-seg-tabs cd-cal-tabs">
                    <button type="button" class="widget-seg-btn${countdownFormCalendar === "lunar" ? " active" : ""}" id="cd-mode-lunar">阴历</button>
                    <button type="button" class="widget-seg-btn${countdownFormCalendar === "solar" ? " active" : ""}" id="cd-mode-solar">公历</button>
                  </div>
                  <span class="cd-mode-hint">${countdownFormCalendar === "lunar" ? "每年自动换算公历" : "适合纪念日 / 发薪日"}</span>
                </div>
                <input type="text" class="cd-input" id="cd-title-input" maxlength="40" value="${escapeHtml(draftTitle)}" placeholder="${countdownFormCalendar === "lunar" ? "事件名称（如：妈妈生日）" : "事件名称（如：发薪日、纪念日）"}" required />
                ${
                  countdownFormCalendar === "lunar"
                    ? `<div class="cd-lunar-row">
                        <select class="cd-select" id="cd-lunar-month" aria-label="阴历月份">${lunarMonthOptions.join("")}</select>
                        <select class="cd-select" id="cd-lunar-day" aria-label="阴历日期">${lunarDayOptions.join("")}</select>
                        <label class="cd-check-label"><input type="checkbox" id="cd-lunar-leap"${defaultLunarLeap ? " checked" : ""} /> 闰月</label>
                      </div>`
                    : `<div class="cd-solar-row">
                        <input type="date" class="cd-input cd-date-input" id="cd-date-input" value="${escapeHtml(defaultSolarDate)}" required />
                        <label class="cd-check-label"><input type="checkbox" id="cd-repeat-input" checked /> 每年重复</label>
                      </div>`
                }
                <div class="cd-form-actions">
                  <span class="cd-preview-text" id="cd-preview-text"></span>
                  <button type="submit" class="bento-mini-btn cd-submit-btn">保存</button>
                </div>
              </form>`
            : ""
        }
        ${
          customItems.length > 0
            ? `<div class="widget-section-label">我的倒计时</div>
               <div class="cd-list" id="cd-custom-list"></div>`
            : countdownFormOpen
              ? ""
              : `<div class="widget-empty-hint">暂无自定义倒计时，点右上角「+ 添加」可记阴历生日或重要日子</div>`
        }
        <div class="widget-section-label">近期节日</div>
        <div class="cd-list cd-fest-list">
          ${festivals
            .map((item) => {
              const badge = formatCountdownBadge(item.daysLeft);
              return `
                <div class="cd-item">
                  <div class="cd-item-info">
                    <span class="cd-item-title">${escapeHtml(item.title)}</span>
                    <span class="cd-item-date">${escapeHtml(item.date)}</span>
                  </div>
                  <span class="cd-badge ${badge.cls}">${escapeHtml(badge.text)}</span>
                </div>
              `;
            })
            .join("")}
        </div>
      `;

      const toggleBtn = card.querySelector("#cd-toggle-form");
      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => {
          countdownFormOpen = !countdownFormOpen;
          renderCountdownCard();
          if (countdownFormOpen) {
            const inp = card.querySelector("#cd-title-input");
            if (inp) inp.focus();
          }
        });
      }

      const form = card.querySelector("#cd-add-form");
      if (form) {
        const titleInp = form.querySelector("#cd-title-input");
        const previewEl = form.querySelector("#cd-preview-text");

        const updateLunarPreview = () => {
          if (!previewEl) return;
          if (countdownFormCalendar === "lunar") {
            const m = Number(form.querySelector("#cd-lunar-month").value);
            const d = Number(form.querySelector("#cd-lunar-day").value);
            const leap = form.querySelector("#cd-lunar-leap").checked;
            const nextDt = resolveNextLunarDate(m, d, leap, today);
            if (nextDt) {
              const left = diffDays(today, nextDt);
              previewEl.textContent = left === 0
                ? `下次：今天 (${dateKey(nextDt)})`
                : `下次：${dateKey(nextDt)}（${left}天后）`;
            } else {
              previewEl.textContent = "";
            }
          } else {
            previewEl.textContent = "";
          }
        };

        const captureDraft = () => ({
          title: titleInp ? titleInp.value : "",
          date: form.querySelector("#cd-date-input") ? form.querySelector("#cd-date-input").value : defaultSolarDate,
          lunarMonth: form.querySelector("#cd-lunar-month") ? Number(form.querySelector("#cd-lunar-month").value) : defaultLunarMonth,
          lunarDay: form.querySelector("#cd-lunar-day") ? Number(form.querySelector("#cd-lunar-day").value) : defaultLunarDay,
          lunarLeap: form.querySelector("#cd-lunar-leap") ? form.querySelector("#cd-lunar-leap").checked : defaultLunarLeap
        });

        card.querySelector("#cd-mode-lunar").addEventListener("click", () => {
          if (countdownFormCalendar === "lunar") return;
          const draft = captureDraft();
          countdownFormCalendar = "lunar";
          renderCountdownCard(draft);
        });
        card.querySelector("#cd-mode-solar").addEventListener("click", () => {
          if (countdownFormCalendar === "solar") return;
          const draft = captureDraft();
          countdownFormCalendar = "solar";
          renderCountdownCard(draft);
        });

        if (countdownFormCalendar === "lunar") {
          form.querySelector("#cd-lunar-month").addEventListener("change", updateLunarPreview);
          form.querySelector("#cd-lunar-day").addEventListener("change", updateLunarPreview);
          form.querySelector("#cd-lunar-leap").addEventListener("change", updateLunarPreview);
          updateLunarPreview();
        }

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const title = titleInp.value.trim().slice(0, 40);
          if (!title) return;

          let newItem = null;
          if (countdownFormCalendar === "lunar") {
            const lunarMonth = Number(form.querySelector("#cd-lunar-month").value);
            const lunarDay = Number(form.querySelector("#cd-lunar-day").value);
            const lunarLeap = form.querySelector("#cd-lunar-leap").checked;
            const nextDt = resolveNextLunarDate(lunarMonth, lunarDay, lunarLeap, today);
            if (!nextDt) return;
            newItem = {
              id: makeId("c"),
              title,
              calendar: "lunar",
              lunarMonth,
              lunarDay,
              lunarLeap,
              date: dateKey(nextDt),
              repeat: "yearly"
            };
          } else {
            const date = form.querySelector("#cd-date-input").value;
            const repeat = form.querySelector("#cd-repeat-input").checked ? "yearly" : "none";
            if (!parseIsoDate(date)) return;
            newItem = {
              id: makeId("c"),
              title,
              calendar: "solar",
              date,
              repeat
            };
          }

          widgetsState.countdowns = [
            ...(Array.isArray(widgetsState.countdowns) ? widgetsState.countdowns : []),
            newItem
          ].slice(0, 20);
          countdownFormOpen = false;
          syncCountdownChip();
          renderCountdownCard();
          scheduleSaveWidgetsState(true);
        });
      }

      const customListEl = card.querySelector("#cd-custom-list");
      if (customListEl) {
        customItems.forEach((item) => {
          const row = document.createElement("div");
          row.className = `cd-item${item.pinned ? " is-pinned" : ""}`;
          const badge = formatCountdownBadge(item.daysLeft);
          const isLunar = item.calendar === "lunar";
          const dateLabel = isLunar
            ? `${formatLunarLabel(item.lunarMonth, item.lunarDay, item.lunarLeap)} · ${dateKey(item.targetDate)}`
            : item.repeat === "yearly"
              ? `${item.date.slice(5)} · 每年`
              : item.date;
          row.innerHTML = `
            <div class="cd-item-info">
              <div class="cd-item-title-row">
                ${isLunar ? `<span class="cd-cal-tag is-lunar">阴</span>` : ""}
                <span class="cd-item-title">${escapeHtml(item.title)}</span>
              </div>
              <span class="cd-item-date">${escapeHtml(dateLabel)}</span>
            </div>
            <div class="cd-item-actions">
              <span class="cd-badge ${badge.cls}">${escapeHtml(badge.text)}</span>
              <button type="button" class="widget-pin-btn${item.pinned ? " is-pinned" : ""}" title="${item.pinned ? "取消置顶" : "置顶到首页胶囊显示"}" aria-label="${item.pinned ? "取消置顶" : "置顶"}">📌</button>
              <button type="button" class="widget-del-btn" title="删除" aria-label="删除">✕</button>
            </div>
          `;
          row.querySelector(".widget-pin-btn").addEventListener("click", () => {
            const nextPinned = !item.pinned;
            widgetsState.countdowns = (widgetsState.countdowns || []).map((c) => ({
              ...c,
              pinned: c.id === item.id ? nextPinned : false
            }));
            syncCountdownChip();
            renderCountdownCard();
            scheduleSaveWidgetsState(true);
          });
          row.querySelector(".widget-del-btn").addEventListener("click", () => {
            widgetsState.countdowns = (widgetsState.countdowns || []).filter((c) => c.id !== item.id);
            syncCountdownChip();
            renderCountdownCard();
            scheduleSaveWidgetsState(true);
          });
          customListEl.appendChild(row);
        });
      }
    }

    // ==================== 待办清单 & 随手便签 ====================
    function syncTodoChip() {
      if (!todoChipTextEl || !todoChipBtnEl) return;
      const pendingCount = (widgetsState.todos || []).filter((t) => !t.done).length;
      if (pendingCount > 0) {
        todoChipTextEl.textContent = `待办 ${pendingCount}`;
        todoChipBtnEl.title = `有 ${pendingCount} 项未完成待办（点击展开待办与便签）`;
      } else {
        todoChipTextEl.textContent = "待办";
        todoChipBtnEl.title = "点击打开待办清单与随手便签";
      }
    }

    function renderTodoCard() {
      const card = bentoSlot.querySelector("#bento-todo-card");
      if (!card) return;
      const todos = Array.isArray(widgetsState.todos) ? widgetsState.todos : [];
      const pendingCount = todos.filter((t) => !t.done).length;
      const doneCount = todos.length - pendingCount;

      card.innerHTML = `
        <div class="widget-card-header">
          <div class="widget-seg-tabs">
            <button type="button" class="widget-seg-btn${todoActiveTab === "todo" ? " active" : ""}" id="todo-tab-list">
              待办${pendingCount > 0 ? ` (${pendingCount})` : ""}
            </button>
            <button type="button" class="widget-seg-btn${todoActiveTab === "note" ? " active" : ""}" id="todo-tab-note">
              便签
            </button>
          </div>
          <span class="widget-sync-tag" id="todo-sync-status"></span>
        </div>
        ${
          todoActiveTab === "todo"
            ? `<form class="todo-add-row" id="todo-add-form">
                <input type="text" class="city-picker-input" id="todo-add-input" maxlength="160" placeholder="添加待办，按 Enter 确认..." autocomplete="off" />
                <button type="submit" class="bento-mini-btn cd-submit-btn">添加</button>
              </form>
              <div class="todo-list" id="todo-items-slot"></div>
              ${
                todos.length > 0
                  ? `<div class="widget-card-footer">
                      <span class="widget-footer-info">${pendingCount} 项待办 · ${doneCount} 项已完成</span>
                      ${doneCount > 0 ? `<button type="button" class="bento-mini-btn" id="todo-clear-done">清除已完成</button>` : ""}
                    </div>`
                  : ""
              }`
            : `<textarea class="todo-note-area" id="todo-note-input" maxlength="5000" placeholder="随手记点灵感、临时链接或备忘，自动同步到云端...">${escapeHtml(widgetsState.note || "")}</textarea>
               <div class="widget-card-footer">
                 <span class="widget-footer-info" id="todo-note-count">${(widgetsState.note || "").length} / 5000 字</span>
                 ${widgetsState.note ? `<button type="button" class="bento-mini-btn" id="todo-note-clear">清空</button>` : ""}
               </div>`
        }
      `;

      syncSaveStatusLabel();

      card.querySelector("#todo-tab-list").addEventListener("click", () => {
        if (todoActiveTab === "todo") return;
        todoActiveTab = "todo";
        renderTodoCard();
      });
      card.querySelector("#todo-tab-note").addEventListener("click", () => {
        if (todoActiveTab === "note") return;
        todoActiveTab = "note";
        renderTodoCard();
        const ta = card.querySelector("#todo-note-input");
        if (ta) ta.focus();
      });

      if (todoActiveTab === "todo") {
        const form = card.querySelector("#todo-add-form");
        const input = card.querySelector("#todo-add-input");
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const text = input.value.trim().slice(0, 160);
          if (!text) return;
          widgetsState.todos = [
            { id: makeId("t"), text, done: false, createdAt: Date.now() },
            ...todos
          ].slice(0, 50);
          syncTodoChip();
          renderTodoCard();
          const nextInp = card.querySelector("#todo-add-input");
          if (nextInp) nextInp.focus();
          scheduleSaveWidgetsState(true);
        });

        const slot = card.querySelector("#todo-items-slot");
        if (todos.length === 0) {
          slot.innerHTML = `<div class="widget-empty-hint">今天还没有待办事项，先记一条吧 ✨</div>`;
        } else {
          todos.forEach((item) => {
            const row = document.createElement("div");
            row.className = `todo-item${item.done ? " is-done" : ""}`;
            row.innerHTML = `
              <label class="todo-item-label">
                <input type="checkbox" ${item.done ? "checked" : ""} />
                <span class="todo-item-text">${escapeHtml(item.text)}</span>
              </label>
              <button type="button" class="widget-del-btn" title="删除">✕</button>
            `;
            row.querySelector("input").addEventListener("change", (e) => {
              item.done = e.target.checked;
              syncTodoChip();
              renderTodoCard();
              scheduleSaveWidgetsState(true);
            });
            row.querySelector(".widget-del-btn").addEventListener("click", () => {
              widgetsState.todos = (widgetsState.todos || []).filter((t) => t.id !== item.id);
              syncTodoChip();
              renderTodoCard();
              scheduleSaveWidgetsState(true);
            });
            slot.appendChild(row);
          });
        }

        const clearDoneBtn = card.querySelector("#todo-clear-done");
        if (clearDoneBtn) {
          clearDoneBtn.addEventListener("click", () => {
            widgetsState.todos = (widgetsState.todos || []).filter((t) => !t.done);
            syncTodoChip();
            renderTodoCard();
            scheduleSaveWidgetsState(true);
          });
        }
      } else {
        const ta = card.querySelector("#todo-note-input");
        const countEl = card.querySelector("#todo-note-count");
        ta.addEventListener("input", () => {
          widgetsState.note = ta.value.slice(0, 5000);
          if (countEl) countEl.textContent = `${widgetsState.note.length} / 5000 字`;
          scheduleSaveWidgetsState(false);
        });
        const clearBtn = card.querySelector("#todo-note-clear");
        if (clearBtn) {
          clearBtn.addEventListener("click", () => {
            if (!confirm("确认清空便签内容？")) return;
            widgetsState.note = "";
            renderTodoCard();
            scheduleSaveWidgetsState(true);
          });
        }
      }
    }

    // ==================== 番茄钟 ====================
    function getPomoDurationSec(mode) {
      return Math.max(1, Math.min(120, Number(pomoCustomMinutes[mode]) || POMO_MODES[mode].defaultMinutes)) * 60;
    }

    function syncPomodoroChip() {
      if (!pomodoroChipTextEl || !pomodoroChipBtnEl) return;
      pomodoroChipBtnEl.classList.toggle("is-running", pomoRunning);
      if (pomoRunning) {
        pomodoroChipTextEl.textContent = formatMmSs(pomoRemainingSec);
        pomodoroChipBtnEl.title = `${POMO_MODES[pomoMode].label}进行中，剩余 ${formatMmSs(pomoRemainingSec)}（点击展开）`;
      } else {
        const totalSec = getPomoDurationSec(pomoMode);
        if (pomoRemainingSec > 0 && pomoRemainingSec < totalSec) {
          pomodoroChipTextEl.textContent = formatMmSs(pomoRemainingSec);
          pomodoroChipBtnEl.title = `${POMO_MODES[pomoMode].label}已暂停（点击继续）`;
        } else {
          pomodoroChipTextEl.textContent = "番茄钟";
          pomodoroChipBtnEl.title = `点击开启${POMO_MODES[pomoMode].label}计时`;
        }
      }
    }

    function notifyPomodoroDone(completedMode) {
      playChime();
      const label = POMO_MODES[completedMode].label;
      pomoFinishedBanner = completedMode === "focus"
        ? "专注完成！喝口水休息一下吧 🎉"
        : `${label}结束，准备开启下一轮专注 💪`;
      try {
        if ("Notification" in global && Notification.permission === "granted") {
          new Notification("SNAIL NAV 番茄钟", { body: pomoFinishedBanner });
        }
      } catch {
        // 忽略通知权限限制
      }
    }

    function tickPomodoro() {
      if (!pomoRunning) return;
      const remain = Math.max(0, (pomoEndAt - Date.now()) / 1000);
      pomoRemainingSec = remain;

      if (remain <= 0) {
        const finishedMode = pomoMode;
        pomoRunning = false;
        pomoEndAt = 0;
        if (finishedMode === "focus") {
          const todayKey = dateKey(new Date());
          pomoStats = readPomodoroStats(todayKey);
          pomoStats.count += 1;
          writePomodoroStats(pomoStats);
          pomoMode = "short";
        } else {
          pomoMode = "focus";
        }
        pomoRemainingSec = getPomoDurationSec(pomoMode);
        notifyPomodoroDone(finishedMode);
        syncPomodoroChip();
        if (openPopover === "pomodoro") renderPomodoroCard();
        return;
      }

      syncPomodoroChip();
      const timeEl = bentoSlot.querySelector("#pomo-display-time");
      if (timeEl) timeEl.textContent = formatMmSs(pomoRemainingSec);
      const progressEl = bentoSlot.querySelector("#pomo-progress-bar");
      if (progressEl) {
        const total = getPomoDurationSec(pomoMode);
        const pct = Math.max(0, Math.min(100, ((total - pomoRemainingSec) / total) * 100));
        progressEl.style.width = `${pct.toFixed(1)}%`;
      }
    }

    function renderPomodoroCard() {
      const card = bentoSlot.querySelector("#bento-pomodoro-card");
      if (!card) return;
      const total = getPomoDurationSec(pomoMode);
      const pct = Math.max(0, Math.min(100, ((total - pomoRemainingSec) / total) * 100));

      card.innerHTML = `
        <div class="widget-card-header">
          <span class="widget-card-title">🍅 番茄钟</span>
          <span class="pomo-stats-pill">今日完成 ${pomoStats.count} 个</span>
        </div>
        <div class="widget-seg-tabs pomo-modes">
          ${Object.keys(POMO_MODES)
            .map(
              (m) => `
              <button type="button" class="widget-seg-btn${pomoMode === m ? " active" : ""}" data-mode="${m}">
                ${POMO_MODES[m].label} ${pomoCustomMinutes[m]}m
              </button>`
            )
            .join("")}
        </div>
        <div class="pomo-display-wrap">
          <div class="pomo-display-time" id="pomo-display-time">${escapeHtml(formatMmSs(pomoRemainingSec))}</div>
          <div class="pomo-progress-track">
            <div class="pomo-progress-bar" id="pomo-progress-bar" style="width:${pct.toFixed(1)}%"></div>
          </div>
          ${pomoFinishedBanner ? `<div class="pomo-banner">${escapeHtml(pomoFinishedBanner)}</div>` : ""}
        </div>
        <div class="pomo-controls">
          <button type="button" class="bento-mini-btn pomo-primary-btn" id="pomo-toggle-btn">
            ${pomoRunning ? "暂停" : "开始专注"}
          </button>
          <button type="button" class="bento-mini-btn" id="pomo-reset-btn">重置</button>
        </div>
        <div class="pomo-custom-row">
          <label for="pomo-min-input">当前时长（分钟）</label>
          <input type="number" class="city-picker-input pomo-min-input" id="pomo-min-input" min="1" max="120" value="${escapeHtml(pomoCustomMinutes[pomoMode])}" />
        </div>
      `;

      card.querySelectorAll("[data-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const nextMode = btn.getAttribute("data-mode");
          if (!POMO_MODES[nextMode]) return;
          pomoMode = nextMode;
          pomoRunning = false;
          pomoEndAt = 0;
          pomoFinishedBanner = "";
          pomoRemainingSec = getPomoDurationSec(pomoMode);
          syncPomodoroChip();
          renderPomodoroCard();
        });
      });

      card.querySelector("#pomo-toggle-btn").addEventListener("click", () => {
        pomoFinishedBanner = "";
        if (pomoRunning) {
          pomoRemainingSec = Math.max(0, (pomoEndAt - Date.now()) / 1000);
          pomoRunning = false;
          pomoEndAt = 0;
        } else {
          if (pomoRemainingSec <= 0) pomoRemainingSec = getPomoDurationSec(pomoMode);
          pomoEndAt = Date.now() + pomoRemainingSec * 1000;
          pomoRunning = true;
          if ("Notification" in global && Notification.permission === "default") {
            Notification.requestPermission().catch(() => {});
          }
        }
        syncPomodoroChip();
        renderPomodoroCard();
      });

      card.querySelector("#pomo-reset-btn").addEventListener("click", () => {
        pomoRunning = false;
        pomoEndAt = 0;
        pomoFinishedBanner = "";
        pomoRemainingSec = getPomoDurationSec(pomoMode);
        syncPomodoroChip();
        renderPomodoroCard();
      });

      const minInput = card.querySelector("#pomo-min-input");
      minInput.addEventListener("change", () => {
        const val = Math.max(1, Math.min(120, Math.round(Number(minInput.value) || POMO_MODES[pomoMode].defaultMinutes)));
        pomoCustomMinutes[pomoMode] = val;
        minInput.value = String(val);
        if (!pomoRunning) {
          pomoRemainingSec = val * 60;
          syncPomodoroChip();
          renderPomodoroCard();
        }
      });
    }

    function renderShell() {
      const { showWeather, showCalendar, showCountdown, showTodo, showPomodoro, active } = getActiveFlags();
      openPopover = null;
      cityPickerOpen = false;
      countdownFormOpen = false;

      if (!active) {
        bentoTimeEl = null;
        compactDateEl = null;
        weatherAnchorEl = null;
        calendarAnchorEl = null;
        countdownAnchorEl = null;
        todoAnchorEl = null;
        pomodoroAnchorEl = null;
        weatherChipBtnEl = null;
        weatherChipIconEl = null;
        calendarChipBtnEl = null;
        countdownChipBtnEl = null;
        countdownChipTextEl = null;
        todoChipBtnEl = null;
        todoChipTextEl = null;
        pomodoroChipBtnEl = null;
        pomodoroChipTextEl = null;
        weatherPopoverEl = null;
        calendarPopoverEl = null;
        countdownPopoverEl = null;
        todoPopoverEl = null;
        pomodoroPopoverEl = null;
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
          ${
            showCountdown
              ? `<div class="widget-anchor" id="countdown-anchor">
                  <button type="button" class="calendar-chip countdown-chip" id="countdown-chip-btn" aria-expanded="false" aria-haspopup="dialog" title="倒计时与纪念日">
                    <span class="calendar-chip-icon" aria-hidden="true">⏳</span>
                    <span id="countdown-chip-text">倒计时</span>
                  </button>
                  <div class="widget-popover countdown-popover" id="countdown-popover" role="dialog" aria-label="倒计时与纪念日" hidden>
                    <div class="widget-card" id="bento-countdown-card"></div>
                  </div>
                </div>`
              : ""
          }
          ${
            showTodo
              ? `<div class="widget-anchor" id="todo-anchor">
                  <button type="button" class="calendar-chip todo-chip" id="todo-chip-btn" aria-expanded="false" aria-haspopup="dialog" title="待办清单与随手便签">
                    <span class="calendar-chip-icon" aria-hidden="true">📝</span>
                    <span id="todo-chip-text">待办</span>
                  </button>
                  <div class="widget-popover todo-popover" id="todo-popover" role="dialog" aria-label="待办清单与便签" hidden>
                    <div class="widget-card" id="bento-todo-card"></div>
                  </div>
                </div>`
              : ""
          }
          ${
            showPomodoro
              ? `<div class="widget-anchor" id="pomodoro-anchor">
                  <button type="button" class="calendar-chip pomodoro-chip" id="pomodoro-chip-btn" aria-expanded="false" aria-haspopup="dialog" title="番茄钟专注计时">
                    <span class="calendar-chip-icon" aria-hidden="true">🍅</span>
                    <span id="pomodoro-chip-text">番茄钟</span>
                  </button>
                  <div class="widget-popover pomodoro-popover" id="pomodoro-popover" role="dialog" aria-label="番茄钟" hidden>
                    <div class="widget-card" id="bento-pomodoro-card"></div>
                  </div>
                </div>`
              : ""
          }
        </div>
      `;

      bentoTimeEl = bentoSlot.querySelector("#bento-clock-time");
      compactDateEl = bentoSlot.querySelector("#compact-date-text");
      weatherAnchorEl = bentoSlot.querySelector("#weather-anchor");
      calendarAnchorEl = bentoSlot.querySelector("#calendar-anchor");
      countdownAnchorEl = bentoSlot.querySelector("#countdown-anchor");
      todoAnchorEl = bentoSlot.querySelector("#todo-anchor");
      pomodoroAnchorEl = bentoSlot.querySelector("#pomodoro-anchor");
      weatherChipBtnEl = bentoSlot.querySelector("#weather-chip-btn");
      weatherChipIconEl = bentoSlot.querySelector("#weather-chip-icon");
      calendarChipBtnEl = bentoSlot.querySelector("#calendar-chip-btn");
      countdownChipBtnEl = bentoSlot.querySelector("#countdown-chip-btn");
      countdownChipTextEl = bentoSlot.querySelector("#countdown-chip-text");
      todoChipBtnEl = bentoSlot.querySelector("#todo-chip-btn");
      todoChipTextEl = bentoSlot.querySelector("#todo-chip-text");
      pomodoroChipBtnEl = bentoSlot.querySelector("#pomodoro-chip-btn");
      pomodoroChipTextEl = bentoSlot.querySelector("#pomodoro-chip-text");
      weatherPopoverEl = bentoSlot.querySelector("#weather-popover");
      calendarPopoverEl = bentoSlot.querySelector("#calendar-popover");
      countdownPopoverEl = bentoSlot.querySelector("#countdown-popover");
      todoPopoverEl = bentoSlot.querySelector("#todo-popover");
      pomodoroPopoverEl = bentoSlot.querySelector("#pomodoro-popover");

      lastRenderedTimeStr = timeStr;
      lastRenderedLunarDayKey = dateKey(now);

      const bindPopover = (btn, pop, key) => {
        if (btn) {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            togglePopover(key);
          });
        }
        if (pop) {
          pop.addEventListener("click", (e) => e.stopPropagation());
        }
      };

      bindPopover(weatherChipBtnEl, weatherPopoverEl, "weather");
      bindPopover(calendarChipBtnEl, calendarPopoverEl, "calendar");
      bindPopover(countdownChipBtnEl, countdownPopoverEl, "countdown");
      bindPopover(todoChipBtnEl, todoPopoverEl, "todo");
      bindPopover(pomodoroChipBtnEl, pomodoroPopoverEl, "pomodoro");

      if (showWeather) {
        syncWeatherChip();
        loadWeather({ force: false });
      }
      if (showCountdown) syncCountdownChip();
      if (showTodo) syncTodoChip();
      if (showPomodoro) syncPomodoroChip();
      if (showCountdown || showTodo) loadWidgetsState();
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
        countdownEnabled: !!nextWidgets.countdownEnabled,
        todoEnabled: !!nextWidgets.todoEnabled,
        pomodoroEnabled: !!nextWidgets.pomodoroEnabled,
        defaultCity: typeof nextWidgets.defaultCity === "string" ? nextWidgets.defaultCity.trim() : ""
      };

      if (!unlocked) {
        weatherState = { status: "idle", data: null, error: "" };
        stateLoadedForKey = "";
        syncStatus = "idle";
        clearTimeout(stateSaveTimer);
        pomoRunning = false;
        pomoEndAt = 0;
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
      const anchorMap = {
        weather: weatherAnchorEl,
        calendar: calendarAnchorEl,
        countdown: countdownAnchorEl,
        todo: todoAnchorEl,
        pomodoro: pomodoroAnchorEl
      };
      const activeAnchor = anchorMap[openPopover];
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
