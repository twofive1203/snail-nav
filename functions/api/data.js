const KV_KEY = "nebula_nav_config_v1";

const DEFAULT_WIDGETS = {
  weatherEnabled: true,
  calendarEnabled: true,
  countdownEnabled: true,
  todoEnabled: true,
  pomodoroEnabled: true,
  defaultCity: "北京"
};

const DEFAULT_CONFIG = {
  siteTitle: "SNAIL NAV",
  bgMode: "constellation",
  widgets: { ...DEFAULT_WIDGETS },
  groups: [
    {
      id: "g_common",
      name: "常用直达",
      icon: "🚀",
      visibility: "public",
      links: [
        { id: "l_1", title: "GitHub", url: "https://github.com", icon: "" },
        { id: "l_2", title: "哔哩哔哩", url: "https://www.bilibili.com", icon: "" },
        { id: "l_3", title: "知乎", url: "https://www.zhihu.com", icon: "" },
        { id: "l_4", title: "豆瓣", url: "https://www.douban.com", icon: "" },
        { id: "l_5", title: "网易云音乐", url: "https://music.163.com", icon: "🎵" }
      ]
    },
    {
      id: "g_ai",
      name: "AI & 开发",
      icon: "🤖",
      visibility: "public",
      links: [
        { id: "l_6", title: "ChatGPT", url: "https://chatgpt.com", icon: "✨" },
        { id: "l_7", title: "DeepSeek", url: "https://chat.deepseek.com", icon: "🐋" },
        { id: "l_8", title: "MDN 文档", url: "https://developer.mozilla.org", icon: "" },
        { id: "l_9", title: "掘金", url: "https://juejin.cn", icon: "" }
      ]
    },
    {
      id: "g_tools",
      name: "效率工具",
      icon: "🛠️",
      visibility: "public",
      links: [
        { id: "l_10", title: "语雀", url: "https://www.yuque.com", icon: "" },
        { id: "l_11", title: "Notion", url: "https://www.notion.so", icon: "" },
        { id: "l_12", title: "TinyPNG 压缩", url: "https://tinypng.com", icon: "🐼" }
      ]
    }
  ]
};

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

function isPrivateGroup(group) {
  return !!(group && group.visibility === "private");
}

// 未标记的旧分组保持公开，避免升级后前台突然变空。
function normalizeGroups(groups) {
  if (!Array.isArray(groups)) return [];
  return groups.map((group) => ({
    ...group,
    visibility: isPrivateGroup(group) ? "private" : "public"
  }));
}

function normalizeWidgets(widgets) {
  const src = widgets && typeof widgets === "object" ? widgets : {};
  const city = typeof src.defaultCity === "string"
    ? src.defaultCity.trim().slice(0, 32)
    : DEFAULT_WIDGETS.defaultCity;
  return {
    weatherEnabled: src.weatherEnabled === undefined ? DEFAULT_WIDGETS.weatherEnabled : !!src.weatherEnabled,
    calendarEnabled: src.calendarEnabled === undefined ? DEFAULT_WIDGETS.calendarEnabled : !!src.calendarEnabled,
    countdownEnabled: src.countdownEnabled === undefined ? DEFAULT_WIDGETS.countdownEnabled : !!src.countdownEnabled,
    todoEnabled: src.todoEnabled === undefined ? DEFAULT_WIDGETS.todoEnabled : !!src.todoEnabled,
    pomodoroEnabled: src.pomodoroEnabled === undefined ? DEFAULT_WIDGETS.pomodoroEnabled : !!src.pomodoroEnabled,
    defaultCity: city
  };
}

function authorize(request, env) {
  if (!env.ADMIN_KEY) return false;
  const inputKey = request.headers.get("X-Admin-Key") || "";
  if (!inputKey) return false;
  return timingSafeEqual(inputKey, env.ADMIN_KEY);
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Vary": "X-Admin-Key"
    }
  });
}

// 公开读取：私密分组的名称和链接都不下发，只告知数量。
export async function onRequestGet(context) {
  const { request, env } = context;

  try {
    let data = DEFAULT_CONFIG;
    if (env.NAV_KV) {
      const stored = await env.NAV_KV.get(KV_KEY, "json");
      if (stored && Array.isArray(stored.groups)) data = stored;
    }

    const groups = normalizeGroups(data.groups);
    const privateCount = groups.filter(isPrivateGroup).length;
    const keySent = !!(request.headers.get("X-Admin-Key") || "");

    if (keySent && !env.ADMIN_KEY) {
      return json({ error: "服务端未配置 ADMIN_KEY 环境变量" }, 500);
    }
    if (keySent && !authorize(request, env)) {
      return json({ error: "后台密钥错误" }, 401);
    }

    const unlocked = keySent && authorize(request, env);
    const visibleGroups = unlocked ? groups : groups.filter((group) => !isPrivateGroup(group));
    const widgets = unlocked
      ? normalizeWidgets(data.widgets)
      : {
          weatherEnabled: false,
          calendarEnabled: false,
          countdownEnabled: false,
          todoEnabled: false,
          pomodoroEnabled: false,
          defaultCity: ""
        };

    return json({
      siteTitle: data.siteTitle || DEFAULT_CONFIG.siteTitle,
      bgMode: data.bgMode || DEFAULT_CONFIG.bgMode,
      unlocked,
      privateCount,
      widgets,
      groups: visibleGroups
    });
  } catch (err) {
    return json({ error: "读取云端数据失败", detail: err.message }, 500);
  }
}

// 鉴权保存导航配置
export async function onRequestPut(context) {
  const { request, env } = context;

  if (!env.ADMIN_KEY) {
    return json({ error: "服务端未配置 ADMIN_KEY 环境变量" }, 500);
  }
  if (!env.NAV_KV) {
    return json(
      { error: "服务端未绑定 NAV_KV 命名空间，请在 Cloudflare 后台绑定 KV" },
      500
    );
  }

  const inputKey = request.headers.get("X-Admin-Key") || "";
  if (!timingSafeEqual(inputKey, env.ADMIN_KEY)) {
    return json({ error: "未授权或后台密钥已失效，请重新登录" }, 401);
  }

  try {
    const body = await request.json();
    if (!body || !Array.isArray(body.groups)) {
      return json({ error: "数据结构不合法，缺少 groups 数组" }, 400);
    }

    const validModes = ["constellation", "warp", "matrix", "static"];
    const sanitized = {
      siteTitle: String(body.siteTitle || "SNAIL NAV").trim().slice(0, 32) || "SNAIL NAV",
      bgMode: validModes.includes(body.bgMode) ? body.bgMode : "constellation",
      widgets: normalizeWidgets(body.widgets),
      groups: normalizeGroups(body.groups)
    };

    await env.NAV_KV.put(KV_KEY, JSON.stringify(sanitized));
    return json({ ok: true, data: sanitized });
  } catch (err) {
    return json({ error: "保存失败", detail: err.message }, 400);
  }
}
