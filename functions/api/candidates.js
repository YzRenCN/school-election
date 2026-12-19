// functions/api/candidates.js

import {
  success,
  fail,
  readJson,
  cleanText,
  textLength,
  containsBlockedWords,
  validateAvatarUrl,
  clearCandidateCaches,
  requestError
} from "../_lib/utils.js";

const CACHE_TTL = 60;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 30;

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB || !env.CANDIDATE_CACHE) {
      return fail("SERVICE_NOT_CONFIGURED", "服务尚未完成配置，请联系管理员。", 503);
    }

    const url = new URL(request.url);

    const sort = url.searchParams.get("sort") || "votes";

    if (!["votes", "new", "random"].includes(sort)) {
      return fail("INVALID_SORT", "排序方式不正确。", 400);
    }

    const page = Math.max(
      1,
      Math.min(100000, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1)
    );

    const limit = Math.max(
      1,
      Math.min(MAX_LIMIT, Number.parseInt(url.searchParams.get("limit") || String(DEFAULT_LIMIT), 10) || DEFAULT_LIMIT)
    );

    const cacheKey = `candidates:${sort}:page:${page}:limit:${limit}`;

    // 优先读取 KV
    try {
      const cached = await env.CANDIDATE_CACHE.get(cacheKey, "json");

      if (cached) {
        return success(cached);
      }
    } catch {
      // KV 暂时不可用时，直接查询 D1
    }

    const offset = (page - 1) * limit;

    let orderBy;

    if (sort === "votes") {
      orderBy = "net_score DESC, upvote_count DESC, created_at ASC";
    } else if (sort === "new") {
      orderBy = "created_at DESC";
    } else {
      orderBy = "random()";
    }

    const countResult = await env.DB.prepare(
      `SELECT COUNT(*) AS total
       FROM candidates
       WHERE status IN ('active', 'impeached', 'elected')`
    ).first();

    const total = Number(countResult?.total || 0);

    const query = `
      SELECT
        id,
        name,
        bio,
        avatar_url,
        upvote_count,
        downvote_count,
        net_score,
        created_at,
        updated_at,
        status,
        (
          SELECT COUNT(*)
          FROM comments
          WHERE comments.candidate_id = candidates.id
            AND comments.status = 'visible'
        ) AS comment_count
      FROM candidates
      WHERE status IN ('active', 'impeached', 'elected')
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `;

    const result = await env.DB.prepare(query)
      .bind(limit, offset)
      .all();

    const data = {
      candidates: result.results || [],
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
        has_more: page * limit < total
      },
      sort
    };

    // 写入 KV 缓存
    try {
      await env.CANDIDATE_CACHE.put(
        cacheKey,
        JSON.stringify(data),
        { expirationTtl: CACHE_TTL }
      );
    } catch {
      // 缓存写入失败不影响列表返回
    }

    return success(data);
  } catch (error) {
    return fail("SERVER_ERROR", "获取候选人列表失败，请稍后重试。", 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) {
      return fail("SERVICE_NOT_CONFIGURED", "数据库尚未完成配置。", 503);
    }

    let body;

    try {
      body = await readJson(request, 8192);
    } catch (error) {
      return requestError(error);
    }

    const name = cleanText(body.name);
    const bio = cleanText(body.bio);
    const avatarUrl = typeof body.avatar_url === "string"
      ? body.avatar_url.trim()
      : "";

    if (!name || !bio || !avatarUrl) {
      return fail("MISSING_FIELDS", "请填写候选人姓名、简介和头像地址。", 400);
    }

    if (textLength(name) < 2 || textLength(name) > 30) {
      return fail("INVALID_NAME", "候选人姓名必须为 2～30 个字符。", 422);
    }

    if (textLength(bio) < 1 || textLength(bio) > 100) {
      return fail("INVALID_BIO", "候选人简介不能超过 100 个字符。", 422);
    }

    if (!validateAvatarUrl(avatarUrl)) {
      return fail("INVALID_AVATAR_URL", "头像地址不合法，请使用有效的 HTTPS 图片地址。", 422);
    }

    if (containsBlockedWords(name, bio)) {
      return fail("CONTENT_REJECTED", "候选人信息包含不适宜内容，暂时不能提交。", 422);
    }

    const id = crypto.randomUUID();

    const insertResult = await env.DB.prepare(`
      INSERT INTO candidates (
        id,
        name,
        bio,
        avatar_url,
        upvote_count,
        downvote_count,
        status
      )
      VALUES (?, ?, ?, ?, 0, 0, 'active')
    `)
      .bind(id, name, bio, avatarUrl)
      .run();

    if (!insertResult.success) {
      return fail("CREATE_FAILED", "候选人创建失败，请稍后重试。", 500);
    }

    const candidate = await env.DB.prepare(`
      SELECT
        id,
        name,
        bio,
        avatar_url,
        upvote_count,
        downvote_count,
        net_score,
        first_upvote_at,
        status,
        created_at,
        updated_at,
        expires_at
      FROM candidates
      WHERE id = ?
    `)
      .bind(id)
      .first();

    await clearCandidateCaches(env);

    return success({
      message: "新候选人正式参选！",
      candidate
    }, 201);

  } catch (error) {
    return fail("SERVER_ERROR", "创建候选人失败，请稍后重试。", 500);
  }
}
