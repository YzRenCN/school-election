// functions/_lib/utils.js

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    }
  });
}

export function success(data, status = 200) {
  return jsonResponse({
    success: true,
    data
  }, status);
}

export function fail(code, message, status = 400) {
  return jsonResponse({
    success: false,
    error: code,
    message
  }, status);
}

// 统一读取 JSON，并限制请求体大小
export async function readJson(request, maxBytes = 8192) {
  const contentType = request.headers.get("Content-Type") || "";

  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error("INVALID_CONTENT_TYPE");
  }

  const contentLength = Number(request.headers.get("Content-Length") || 0);

  if (contentLength > maxBytes) {
    throw new Error("BODY_TOO_LARGE");
  }

  const text = await request.text();

  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new Error("BODY_TOO_LARGE");
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error("INVALID_JSON");
  }
}

// 清理控制字符及 HTML 标签，保存为普通文本
export function cleanText(value) {
  if (typeof value !== "string") return "";

  return value
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

export function textLength(value) {
  return Array.from(value).length;
}

// 初始敏感词黑名单，可按实际运营需要扩充
const BLOCKED_WORDS = [
  "傻逼",
  "傻b",
  "操你",
  "去死",
  "狗东西",
  "废物",
  "色情",
  "黄片",
  "强奸",
  "卖淫",
  "毒品",
  "赌博"
];

export function containsBlockedWords(...values) {
  const text = values.join(" ").toLowerCase();

  return BLOCKED_WORDS.some(word =>
    text.includes(word.toLowerCase())
  );
}

// 验证请求是否来自本站
export function verifyReferer(request) {
  const requestUrl = new URL(request.url);
  const referer = request.headers.get("Referer");
  const origin = request.headers.get("Origin");

  if (!referer) {
    return false;
  }

  try {
    const refererUrl = new URL(referer);

    if (refererUrl.origin !== requestUrl.origin) {
      return false;
    }

    if (origin && origin !== requestUrl.origin) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

// 使用服务端密钥对 IP 进行 HMAC-SHA256
export async function getIpHash(request, env) {
  const secret = env.IP_HASH_SECRET;

  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("IP_HASH_SECRET_NOT_CONFIGURED");
  }

  const ip = request.headers.get("CF-Connecting-IP");

  if (!ip) {
    throw new Error("CLIENT_IP_UNAVAILABLE");
  }

  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256"
    },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(ip)
  );

  return Array.from(new Uint8Array(signature))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

// 外链头像验证：只允许 HTTPS，拒绝本地地址及 SVG
export function validateAvatarUrl(value) {
  if (typeof value !== "string" || value.length > 2048) {
    return false;
  }

  try {
    const url = new URL(value);

    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;

    const host = url.hostname.toLowerCase();

    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }

    if (/\.svg(?:$|[?#])/i.test(url.pathname + url.search)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

// 清理所有候选人列表缓存
export async function clearCandidateCaches(env) {
  if (!env.CANDIDATE_CACHE) return;

  try {
    let cursor;

    do {
      const result = await env.CANDIDATE_CACHE.list({
        prefix: "candidates:",
        cursor
      });

      await Promise.all(
        result.keys.map(item =>
          env.CANDIDATE_CACHE.delete(item.name)
        )
      );

      cursor = result.list_complete ? undefined : result.cursor;
    } while (cursor);
  } catch {
    // 缓存清理失败不应覆盖已经成功的数据库操作
  }
}

// 统一处理请求体错误
export function requestError(error) {
  if (error.message === "BODY_TOO_LARGE") {
    return fail("BODY_TOO_LARGE", "提交内容过大，请缩短后重试。", 413);
  }

  if (error.message === "INVALID_CONTENT_TYPE") {
    return fail("INVALID_CONTENT_TYPE", "请求格式不正确，请使用 JSON 格式。", 415);
  }

  if (error.message === "INVALID_JSON") {
    return fail("INVALID_JSON", "提交的数据格式错误。", 400);
  }

  return null;
}

// 校验候选人 ID
export function validCandidateId(id) {
  return typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}
