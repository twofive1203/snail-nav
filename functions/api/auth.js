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

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.ADMIN_KEY) {
    return Response.json(
      { ok: false, error: "服务端未配置 ADMIN_KEY 环境变量，请在 Cloudflare 后台设置" },
      { status: 500 }
    );
  }

  try {
    const body = await request.json();
    const inputKey = (body && body.key) ? String(body.key) : "";

    if (!timingSafeEqual(inputKey, env.ADMIN_KEY)) {
      return Response.json({ ok: false, error: "后台密钥错误" }, { status: 401 });
    }

    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false, error: "请求格式错误" }, { status: 400 });
  }
}