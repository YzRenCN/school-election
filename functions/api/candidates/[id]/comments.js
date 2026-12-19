// functions/api/candidates/[id]/comments.js

import {
  success,
  fail,
  readJson,
  cleanText,
  textLength,
  containsBlockedWords,
  verifyReferer,
  validCandidateId,
  requestError
} from "../../../../_lib/utils.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

// 只包含链接的评论不允许提交
function isPureLink(text) {
  const value = text.trim();

  const urlPattern =
    /^(?:(?:https?:\/\/)|(?:www\.))[^\s]+$/i;

  const domainPattern =
    /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?$/i;

  return urlPattern.test(value) || domainPattern.test(value);
}

async function checkCandidate(env, candidateId) {
  return await env.DB.prepare(`
    SELECT id, status
    FROM candidates
    WHERE id = ?
      AND status IN ('active', 'impeached', 'elected')
  `)
    .bind(candidateId)
    .first();
}

// GET /api/candidates/:id/comments
export async function onRequestGet({ request, env, params }) {
  try {
    if (!env.DB) {
      return fail("SERVICE_NOT_CONFIGURED", "数据库尚未完成配置。", 503);
    }

    const candidateId = params.id;

    if (!validCandidateId(candidateId)) {
      return fail("INVALID_CANDIDATE_ID", "候选人编号不正确。", 400);
    }

    const candidate = await checkCandidate(env, candidateId);

    if (!candidate) {
      return fail("CANDIDATE_NOT_FOUND", "没有找到这位候选人。", 404);
    }

    const url = new URL(request.url);

    const page = Math.max(
      1,
      Math.min(100000, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1)
    );

    const limit = Math.max(
      1,
      Math.min(MAX_LIMIT, Number.parseInt(url.searchParams.get("limit") || String(DEFAULT_LIMIT), 10) || DEFAULT_LIMIT)
    );

    const offset = (page - 1) * limit;

    const countResult = await env.DB.prepare(`
      SELECT COUNT(*) AS total
      FROM comments
      WHERE candidate_id = ?
        AND status = 'visible'
    `)
      .bind(candidateId)
      .first();

    const total = Number(countResult?.total || 0);

    const result = await env.DB.prepare(`
      SELECT
        id,
        candidate_id,
        nickname,
        content,
        created_at
      FROM comments
      WHERE candidate_id = ?
        AND status = 'visible'
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?
    `)
      .bind(candidateId, limit, offset)
      .all();

    return success({
      comments: result.results || [],
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
        has_more: page * limit < total
      }
    });

  } catch (error) {
    return fail("SERVER_ERROR", "获取评论失败，请稍后重试。", 500);
  }
}

// POST /api/candidates/:id/comments
export async function onRequestPost({ request, env, params }) {
  try {
    if (!env.DB) {
      return fail("SERVICE_NOT_CONFIGURED", "数据库尚未完成配置。", 503);
    }

    const candidateId = params.id;

    if (!validCandidateId(candidateId)) {
      return fail("INVALID_CANDIDATE_ID", "候选人编号不正确。", 400);
    }

    if (!verifyReferer(request)) {
      return fail("INVALID_REFERER", "请求来源验证失败，请从网站页面发表评论。", 403);
    }

    const candidate = await checkCandidate(env, candidateId);

    if (!candidate) {
      return fail("CANDIDATE_NOT_FOUND", "没有找到这位候选人，或者该候选人已结束参选。", 404);
    }

    let body;

    try {
      body = await readJson(request, 8192);
    } catch (error) {
      return requestError(error);
    }

    const nickname = cleanText(body.nickname);
    const content = cleanText(body.content);

    if (!nickname || !content) {
      return fail("MISSING_FIELDS", "请填写昵称和评论内容。", 400);
    }

    if (textLength(nickname) < 1 || textLength(nickname) > 20) {
      return fail("INVALID_NICKNAME", "昵称必须为 1～20 个字符。", 422);
    }

    if (textLength(content) < 1 || textLength(content) > 200) {
      return fail("INVALID_COMMENT_LENGTH", "评论必须为 1～200 个字符。", 422);
    }

    if (isPureLink(content)) {
      return fail("PURE_LINK_NOT_ALLOWED", "评论不能只包含网址，请发表有实际内容的观点。", 422);
    }

    if (containsBlockedWords(nickname, content)) {
      return fail("CONTENT_REJECTED", "评论包含不适宜内容，请修改后重新提交。", 422);
    }

    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);

    const insertResult = await env.DB.prepare(`
      INSERT INTO comments (
        id,
        candidate_id,
        nickname,
        content,
        status,
        created_at
      )
      VALUES (?, ?, ?, ?, 'visible', ?)
    `)
      .bind(
        id,
        candidateId,
        nickname,
        content,
        now
      )
      .run();

    if (!insertResult.success) {
      return fail("COMMENT_FAILED", "评论提交失败，请稍后重试。", 500);
    }

    const commentCountResult = await env.DB.prepare(`
      SELECT COUNT(*) AS total
      FROM comments
      WHERE candidate_id = ?
        AND status = 'visible'
    `)
      .bind(candidateId)
      .first();

    const comment = {
      id,
      candidate_id: candidateId,
      nickname,
      content,
      created_at: now
    };

    return success({
      message: "发言成功，已记录你的精彩观点！",
      comment,
      comment_count: Number(commentCountResult?.total || 0)
    }, 201);

  } catch (error) {
    return fail("SERVER_ERROR", "发表评论失败，请稍后重试。", 500);
  }
}
