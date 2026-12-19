// functions/_lib/utils.js
// 公共工具函数：供所有 Pages Functions 共用

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export function success(data = {}, status = 200) {
  return jsonResponse({
    success: true,
    data
  }, status);
}

export function fail(error, message, status = 400) {
  return jsonResponse({
    success: false,
    error,
    message
  }, status);
}

export async function readJson(request, maxBytes = 8192) {
  const contentLength = Number(request.headers.get("Content-Length") || 0);

  if (contentLength > maxBytes) {
    const error = new Error("REQUEST_TOO_LARGE");
    error.status = 413;
    throw error;
  }

  const text = await request.text();

  if (new TextEncoder().encode(text).length > maxBytes) {
    const error = new Error("REQUEST_TOO_LARGE");
    error.status = 413;
    throw error;
  }

  try {
    const body = JSON.parse(text);

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("INVALID_JSON");
    }

    return body;
  } catch {
    const error = new Error("INVALID_JSON");
    error.status = 400;
    throw error;
  }
}

export function cleanText(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .normalize("NFC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
}

export function textLength(value) {
  return Array.from(String(value || "")).length;
}

const BLOCKED_WORDS = [
  "去死",
  "杀了",
  "人肉",
  "色情",
  "赌博"
];

export function containsBlockedWords(...values) {
  const text = values
    .filter(value => typeof value === "string")
    .join(" ")
    .toLowerCase();

  return BLOCKED_WORDS.some(word => text.includes(word));
}

export function verifyReferer(request) {
  const requestUrl = new URL(request.url);

  const origin = request.headers.get("Origin");
  const referer = request.headers.get("Referer");

  let sourceUrl;

  try {
    if (origin) {
      sourceUrl = new URL(origin);
    } else if (referer) {
      sourceUrl = new URL(referer);
    } else {
      return false;
    }
  } catch {
    return false;
  }

  return sourceUrl.origin === requestUrl.origin;
}

export async function getIpHash(request, env) {
  const secret = env.IP_HASH_SECRET;

  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("IP_HASH_SECRET_NOT_CONFIGURED");
  }

  const ip = request.headers.get("CF-Connecting-IP");

  if (!ip) {
    throw new Error("IP_UNAVAILABLE");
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

export function validateAvatarUrl(value) {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 2048
  ) {
    return false;
  }

  try {
    const url = new URL(value);

    if (url.protocol !== "https:") {
      return false;
    }

    if (!url.hostname || url.username || url.password) {
      return false;
    }

    const hostname = url.hostname.toLowerCase();

    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname.startsWith("10.") ||
      hostname.startsWith("192.168.") ||
      hostname.startsWith("169.254.")
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function clearCandidateCaches(env) {
  if (!env.CANDIDATE_CACHE) {
    return;
  }

  try {
    let cursor;

    do {
      const result = await env.CANDIDATE_CACHE.list({
        prefix: "candidates:",
        limit: 1000,
        cursor
      });

      await Promise.all(
        (result.keys || []).map(item =>
          env.CANDIDATE_CACHE.delete(item.name)
        )
      );

      cursor = result.list_complete ? undefined : result.cursor;
    } while (cursor);
  } catch {
    // 缓存清理失败不影响数据库操作结果
  }
}

export function requestError(error) {
  if (error?.status === 413) {
    return fail(
      "REQUEST_TOO_LARGE",
      "提交内容过大，请缩短内容后重试。",
      413
    );
  }

  return fail(
    "INVALID_REQUEST",
    "请求内容不正确，请检查后重试。",
    400
  );
}

export function validCandidateId(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
