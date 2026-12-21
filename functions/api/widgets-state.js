const WIDGETS_KV_KEY = "nebula_widgets_state_v1";

const DEFAULT_STATE = {
  todos: [],
  note: "",
  countdowns: [],
  updatedAt: 0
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

function isValidDateStr(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function sanitizeId(raw, fallback) {
  const str = String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return str || fallback;
}

function sanitizeState(body) {
  const src = body && typeof body === "object" ? body : {};

  const todos = Array.isArray(src.todos)
    ? src.todos
        .slice(0, 50)
        .map((item, idx) => {
          if (!item || typeof item !== "object") return null;
          const text = String(item.text || "").trim().slice(0, 160);
          if (!text) return null;
          return {
            id: sanitizeId(item.id, `t_${Date.now()}_${idx}`),
            text,
            done: !!item.done,
            createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now()
          };
        })
        .filter(Boolean)
    : [];

  const note = typeof src.note === "string" ? src.note.slice(0, 5000) : "";

  let hasPinned = false;
  const countdowns = Array.isArray(src.countdowns)
    ? src.countdowns
        .slice(0, 20)
        .map((item, idx) => {
          if (!item || typeof item !== "object") return null;
          const title = String(item.title || "").trim().slice(0, 40);
          if (!title) return null;
          const id = sanitizeId(item.id, `c_${Date.now()}_${idx}`);
          const repeat = item.repeat === "yearly" ? "yearly" : "none";
          const calendar = item.calendar === "lunar" ? "lunar" : "solar";
          const pinned = !hasPinned && !!item.pinned;

          if (calendar === "lunar") {
            const lunarMonth = Math.round(Number(item.lunarMonth));
            const lunarDay = Math.round(Number(item.lunarDay));
            if (lunarMonth < 1 || lunarMonth > 12 || lunarDay < 1 || lunarDay > 30) return null;
            if (pinned) hasPinned = true;
            const date = isValidDateStr(String(item.date || "").trim())
              ? String(item.date).trim()
              : "";
            return {
              id,
              title,
              calendar: "lunar",
              lunarMonth,
              lunarDay,
              lunarLeap: !!item.lunarLeap,
              date,
              repeat: "yearly",
              pinned
            };
          }

          const date = String(item.date || "").trim();
          if (!isValidDateStr(date)) return null;
          if (pinned) hasPinned = true;
          return {
            id,
            title,
            calendar: "solar",
            date,
            repeat,
            pinned
          };
        })
        .filter(Boolean)
    : [];

  return {
    todos,
    note,
    countdowns,
    updatedAt: Date.now()
  };
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!env.ADMIN_KEY) {
    return json({ error: "服务端未配置 ADMIN_KEY 环境变量" }, 500);
  }
  if (!authorize(request, env)) {
    return json({ error: "需要登录后才能读取组件数据" }, 401);
  }

  try {
    if (!env.NAV_KV) {
      return json({ ...DEFAULT_STATE, storage: "local" });
    }
    const stored = await env.NAV_KV.get(WIDGETS_KV_KEY, "json");
    if (!stored || typeof stored !== "object") {
      return json({ ...DEFAULT_STATE, storage: "kv" });
    }
    const sanitized = sanitizeState(stored);
    sanitized.updatedAt = Number.isFinite(Number(stored.updatedAt)) ? Number(stored.updatedAt) : 0;
    return json({ ...sanitized, storage: "kv" });
  } catch (err) {
    return json({ error: "读取组件数据失败", detail: err.message }, 500);
  }
}

export async function onRequestPut(context) {
  const { request, env } = context;

  if (!env.ADMIN_KEY) {
    return json({ error: "服务端未配置 ADMIN_KEY 环境变量" }, 500);
  }
  if (!authorize(request, env)) {
    return json({ error: "未授权或后台密钥已失效，请重新登录" }, 401);
  }
  if (!env.NAV_KV) {
    return json({ error: "服务端未绑定 NAV_KV 命名空间" }, 500);
  }

  try {
    const body = await request.json();
    const sanitized = sanitizeState(body);
    await env.NAV_KV.put(WIDGETS_KV_KEY, JSON.stringify(sanitized));
    return json({ ok: true, data: sanitized, storage: "kv" });
  } catch (err) {
    return json({ error: "保存组件数据失败", detail: err.message }, 400);
  }
}
