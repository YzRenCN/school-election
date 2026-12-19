// functions/api/candidates/[id]/vote.js

import {
  success,
  fail,
  readJson,
  verifyReferer,
  getIpHash,
  clearCandidateCaches,
  requestError,
  validCandidateId
} from "../../../_lib/utils.js";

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
      return fail("INVALID_REFERER", "请求来源验证失败，请从网站页面进行操作。", 403);
    }

    let body;

    try {
      body = await readJson(request, 2048);
    } catch (error) {
      return requestError(error);
    }

    const voteType = body.vote_type;

    if (!["up", "down"].includes(voteType)) {
      return fail("INVALID_VOTE_TYPE", "评价类型不正确，请选择赞成或反对。", 400);
    }

    let ipHash;

    try {
      ipHash = await getIpHash(request, env);
    } catch (error) {
      if (error.message === "IP_HASH_SECRET_NOT_CONFIGURED") {
        return fail("SERVICE_NOT_CONFIGURED", "投票安全配置尚未完成，请联系管理员。", 503);
      }

      return fail("IP_UNAVAILABLE", "暂时无法识别本次请求，请稍后重试。", 400);
    }

    const now = Math.floor(Date.now() / 1000);

    // UTC 自然小时，例如 12:00～12:59 属于同一窗口
    const hourBucket = Math.floor(now / 3600);

    const voteId = crypto.randomUUID();

    /*
     * 使用 INSERT ... SELECT：
     * 1. 只允许 active / impeached 候选人接受评价。
     * 2. 创建超过 3 小时且没有赞成票的候选人不能再获得评价。
     * 3. 唯一约束保证同一 IP、候选人、小时窗口只能插入一条记录。
     *
     * 数据库触发器负责自动增加票数。
     */
    const insertResult = await env.DB.prepare(`
      INSERT INTO vote_log (
        id,
        candidate_id,
        vote_type,
        ip_hash,
        created_at,
        hour_bucket
      )
      SELECT
        ?,
        id,
        ?,
        ?,
        ?,
        ?
      FROM candidates
      WHERE id = ?
        AND status IN ('active', 'impeached')
        AND NOT (
          expires_at <= ?
          AND upvote_count = 0
        )
    `)
      .bind(
        voteId,
        voteType,
        ipHash,
        now,
        hourBucket,
        candidateId,
        now
      )
      .run();

    const changes = Number(insertResult.meta?.changes || 0);

    if (changes === 0) {
      const candidate = await env.DB.prepare(`
        SELECT id, status, expires_at, upvote_count
        FROM candidates
        WHERE id = ?
      `)
        .bind(candidateId)
        .first();

      if (!candidate) {
        return fail("CANDIDATE_NOT_FOUND", "没有找到这位候选人。", 404);
      }

      if (
        candidate.status === "expired" ||
        (candidate.expires_at <= now && candidate.upvote_count === 0)
      ) {
        return fail("CANDIDATE_EXPIRED", "这位候选人已经超过新人考核期限，参选资格已撤销。", 410);
      }

      if (candidate.status === "impeached") {
        return fail("CANDIDATE_IMPEACHED", "这位候选人目前处于弹劾状态，暂不能继续评价。", 409);
      }

      if (candidate.status === "elected") {
        return fail("CANDIDATE_ELECTED", "这位候选人已经当选，投票通道已关闭。", 409);
      }

      if (candidate.status === "rejected") {
        return fail("CANDIDATE_REJECTED", "这位候选人未通过内容审核。", 403);
      }

      return fail("VOTE_NOT_ACCEPTED", "本次评价没有成功，请稍后重试。", 409);
    }

    const updatedCandidate = await env.DB.prepare(`
      SELECT
        id,
        upvote_count,
        downvote_count,
        net_score,
        status,
        first_upvote_at
      FROM candidates
      WHERE id = ?
    `)
      .bind(candidateId)
      .first();

    await clearCandidateCaches(env);

    return success({
      message: voteType === "up"
        ? "支持成功，感谢你的热情！"
        : "反对意见已记录，感谢参与监督！",
      vote_type: voteType,
      candidate: updatedCandidate,
      hour_bucket: hourBucket
    });

  } catch (error) {
    const message = String(error.message || "").toLowerCase();

    if (
      message.includes("uq_vote_candidate_ip_hour") ||
      message.includes("unique constraint failed")
    ) {
      return fail(
        "ALREADY_VOTED_THIS_HOUR",
        "本小时你已经评价过这位候选人啦，下一个小时再来吧！",
        409
      );
    }

    if (message.includes("candidate_not_votable")) {
      return fail(
        "CANDIDATE_NOT_VOTABLE",
        "这位候选人当前不能接受评价。",
        409
      );
    }

    return fail("SERVER_ERROR", "投票失败，请稍后重试。", 500);
  }
}
