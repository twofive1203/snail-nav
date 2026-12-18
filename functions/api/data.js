const KV_KEY = "nebula_nav_config_v1";

const DEFAULT_CONFIG = {
  siteTitle: "NEBULA NAV",
  bgMode: "constellation",
  groups: [
    {
      id: "g_common",
      name: "常用直达",
      icon: "🚀",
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

// 公开读取导航配置
export async function onRequestGet(context) {
  const { env } = context;

  try {
    if (!env.NAV_KV) {
      return Response.json(DEFAULT_CONFIG, {
        headers: { "Cache-Control": "no-store" }
      });
    }

    const stored = await env.NAV_KV.get(KV_KEY, "json");
    const data = stored && Array.isArray(stored.groups) ? stored : DEFAULT_CONFIG;

    return Response.json(data, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (err) {
    return Response.json(
      { error: "读取云端数据失败", detail: err.message },
      { status: 500 }
    );
  }
}

// 鉴权保存导航配置
export async function onRequestPut(context) {
  const { request, env } = context;

  if (!env.ADMIN_KEY) {
    return Response.json({ error: "服务端未配置 ADMIN_KEY 环境变量" }, { status: 500 });
  }
  if (!env.NAV_KV) {
    return Response.json(
      { error: "服务端未绑定 NAV_KV 命名空间，请在 Cloudflare 后台绑定 KV" },
      { status: 500 }
    );
  }

  const inputKey = request.headers.get("X-Admin-Key") || "";
  if (!timingSafeEqual(inputKey, env.ADMIN_KEY)) {
    return Response.json({ error: "未授权或后台密钥已失效，请重新登录" }, { status: 401 });
  }

  try {
    const body = await request.json();
    if (!body || !Array.isArray(body.groups)) {
      return Response.json({ error: "数据结构不合法，缺少 groups 数组" }, { status: 400 });
    }

    const validModes = ["constellation", "warp", "matrix"];
    const sanitized = {
      siteTitle: String(body.siteTitle || "NEBULA NAV").trim().slice(0, 32) || "NEBULA NAV",
      bgMode: validModes.includes(body.bgMode) ? body.bgMode : "constellation",
      groups: body.groups
    };

    await env.NAV_KV.put(KV_KEY, JSON.stringify(sanitized));
    return Response.json({ ok: true, data: sanitized });
  } catch (err) {
    return Response.json({ error: "保存失败", detail: err.message }, { status: 400 });
  }
}