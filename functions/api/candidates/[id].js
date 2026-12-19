
import {
  success,
  fail,
  validCandidateId
} from "../../_lib/utils.js";

export async function onRequestGet({ request, env, params }) {
  if (!env.DB) {
    return fail("SERVICE_UNAVAILABLE", "数据库暂时不可用。", 503);
  }

  const id = params.id;

  if (!validCandidateId(id)) {
    return fail("INVALID_ID", "候选人编号无效。", 400);
  }

  try {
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
        expires_at,
        (
          SELECT COUNT(*)
          FROM comments
          WHERE comments.candidate_id = candidates.id
            AND comments.status = 'visible'
        ) AS comment_count
      FROM candidates
      WHERE id = ?
      LIMIT 1
    `).bind(id).first();

    if (!candidate) {
      return fail("NOT_FOUND", "没有找到这位候选人的档案。", 404);
    }

    return success({
      candidate
    });
  } catch (error) {
    console.error("Get candidate detail failed:", error);
    return fail("INTERNAL_ERROR", "读取候选人档案失败，请稍后再试。", 500);
  }
}
