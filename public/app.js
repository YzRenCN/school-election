
(() => {
  "use strict";

  const API = "/api/candidates";
  const PAGE_SIZE = 12;

  const state = {
    sort: "votes",
    page: 1,
    hasMore: false,
    loading: false,
    candidates: [],
    detail: null,
    commentsPage: 1
  };

  const $ = (selector, root = document) => root.querySelector(selector);

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function setText(selector, value) {
    const node = $(selector);
    if (node) node.textContent = String(value ?? "");
  }

  function number(value) {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  }

  function candidateScore(candidate) {
    return number(candidate.upvote_count) - number(candidate.downvote_count);
  }

  function unwrap(payload) {
    if (payload && typeof payload === "object" && payload.data !== undefined) {
      return payload.data;
    }
    return payload;
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      }
    });

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("服务器返回了无法识别的数据。");
    }

    if (!response.ok) {
      const message =
        payload?.message ||
        payload?.error ||
        `请求失败（HTTP ${response.status}）`;
      throw new Error(message);
    }

    if (payload && payload.success === false) {
      throw new Error(payload.message || "请求未成功。");
    }

    return unwrap(payload);
  }

  function showToast(message, type = "success") {
    const region = $("#toast-region");
    if (!region) return;

    const toast = element("div", `toast ${type}`, message);
    region.appendChild(toast);

    window.setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  function formatDate(value) {
    if (!value) return "时间待更新";

    let date;
    if (typeof value === "number" || /^\d+$/.test(String(value))) {
      const numeric = Number(value);
      date = new Date(numeric < 100000000000 ? numeric * 1000 : numeric);
    } else {
      date = new Date(value);
    }

    if (Number.isNaN(date.getTime())) return "时间待更新";

    return date.toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function getStatus(candidate) {
    if (candidate.status === "impeached" ||
        number(candidate.downvote_count) > number(candidate.upvote_count)) {
      return { text: "已遭弹劾", className: "impeached" };
    }

    if (candidate.status === "elected") {
      return { text: "已当选", className: "elected" };
    }

    return { text: "正常参选", className: "" };
  }

  function getVoteKey(candidateId) {
    const now = Math.floor(Date.now() / 1000);
    const hourBucket = Math.floor(now / 3600);
    return `school-election-vote:${candidateId}:${hourBucket}`;
  }

  function hasVotedLocally(candidateId) {
    try {
      return Boolean(localStorage.getItem(getVoteKey(candidateId)));
    } catch {
      return false;
    }
  }

  function rememberVoteLocally(candidateId, voteType) {
    try {
      localStorage.setItem(getVoteKey(candidateId), voteType);
    } catch {
      // 本地存储不可用时仍以服务器投票结果为准。
    }
  }

  function createAvatar(url, name, className = "candidate-avatar") {
    const img = element("img", className);
    img.alt = `${name || "候选人"}的头像`;
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";

    img.addEventListener("error", () => {
      const fallback = element(
        "div",
        `${className} candidate-avatar-fallback`,
        String(name || "?").slice(0, 1)
      );
      img.replaceWith(fallback);
    }, { once: true });

    if (typeof url === "string" && url.startsWith("https://")) {
      img.src = url;
    } else {
      img.dispatchEvent(new Event("error"));
    }

    return img;
  }

  function createScoreItem(label, value, extraClass = "") {
    const wrapper = element("div", `score-item ${extraClass}`);
    wrapper.appendChild(element("span", "", label));
    wrapper.appendChild(element("strong", "", number(value)));
    return wrapper;
  }

  function createCandidateCard(candidate) {
    const card = element("article", "candidate-card");
    const id = String(candidate.id || "");
    const name = String(candidate.name || "未命名候选人");
    const up = number(candidate.upvote_count);
    const down = number(candidate.downvote_count);
    const net = up - down;
    const status = getStatus(candidate);

    card.appendChild(element("div", "card-topline"));

    const main = element("div", "card-main");
    const profile = element("div", "card-profile");

    profile.appendChild(createAvatar(candidate.avatar_url, name));

    const identity = element("div", "candidate-identity");
    identity.appendChild(element("h3", "candidate-name", name));
    identity.appendChild(
      element("span", `status-pill ${status.className}`, status.text)
    );

    profile.appendChild(identity);
    main.appendChild(profile);

    main.appendChild(
      element("p", "candidate-bio", candidate.bio || "这位候选人还没有发表竞选宣言。")
    );

    const score = element("div", "score-panel");
    score.appendChild(createScoreItem("赞成票", up));
    score.appendChild(createScoreItem("反对票", down));
    score.appendChild(createScoreItem("净支持度", net, "net"));
    main.appendChild(score);

    const actions = element("div", "card-actions");

    const upButton = element("button", "vote-button up", `👍 赞成 ${up}`);
    upButton.type = "button";
    upButton.addEventListener("click", () => castVote(id, "up", upButton));

    const downButton = element("button", "vote-button down", `👎 反对 ${down}`);
    downButton.type = "button";
    downButton.addEventListener("click", () => castVote(id, "down", downButton));

    if (hasVotedLocally(id)) {
      upButton.disabled = true;
      downButton.disabled = true;
      upButton.title = "本小时已在此浏览器投过票";
      downButton.title = "本小时已在此浏览器投过票";
    }

    actions.append(upButton, downButton);
    main.appendChild(actions);

    const footer = element("div", "card-footer");
    footer.appendChild(
      element("span", "", `登记于 ${formatDate(candidate.created_at)}`)
    );

    const detailButton = element("button", "detail-link", "查看档案 →");
    detailButton.type = "button";
    detailButton.addEventListener("click", () => openDetail(id));
    footer.appendChild(detailButton);

    main.appendChild(footer);
    card.appendChild(main);

    return card;
  }

  function updateStats(candidates) {
    const list = Array.isArray(candidates) ? candidates : [];
    const totalUp = list.reduce((sum, item) => sum + number(item.upvote_count), 0);
    const totalDown = list.reduce((sum, item) => sum + number(item.downvote_count), 0);

    const leader = [...list].sort((a, b) => {
      const scoreDifference = candidateScore(b) - candidateScore(a);
      if (scoreDifference !== 0) return scoreDifference;
      return number(b.upvote_count) - number(a.upvote_count);
    })[0];

    setText("#stat-candidates", list.length);
    setText("#stat-upvotes", totalUp);
    setText("#stat-downvotes", totalDown);
    setText("#stat-leader", leader ? leader.name : "待产生");
  }

  function getCandidateArray(data) {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.items)) return data.items;
    if (Array.isArray(data?.candidates)) return data.candidates;
    if (Array.isArray(data?.results)) return data.results;
    return [];
  }

  async function loadCandidates({ reset = false } = {}) {
    if (state.loading) return;
    state.loading = true;

    const list = $("#candidate-list");
    const loadMore = $("#load-more");

    if (reset) {
      state.page = 1;
      state.candidates = [];
      list.replaceChildren(element("div", "loading-state", "正在调取候选人档案……"));
    }

    try {
      const params = new URLSearchParams({
        sort: state.sort,
        page: String(state.page),
        limit: String(PAGE_SIZE)
      });

      const data = await request(`${API}?${params.toString()}`);
      const items = getCandidateArray(data);

      if (reset) {
        state.candidates = items;
      } else {
        state.candidates.push(...items);
      }

      state.hasMore =
        data?.has_more === true ||
        data?.hasMore === true ||
        (items.length === PAGE_SIZE);

      renderCandidates(reset);
      updateStats(state.candidates);

      if (loadMore) loadMore.hidden = !state.hasMore;
    } catch (error) {
      if (reset) {
        list.replaceChildren(
          element("div", "empty-state", `候选人档案读取失败：${error.message}`)
        );
      } else {
        showToast(error.message, "error");
      }
    } finally {
      state.loading = false;
    }
  }

  function renderCandidates(reset = true) {
    const list = $("#candidate-list");

    if (reset) list.replaceChildren();

    if (state.candidates.length === 0) {
      list.replaceChildren(
        element("div", "empty-state", "目前还没有候选人。勇士，请提交你的参选申请！")
      );
      return;
    }

    const start = reset
      ? 0
      : Math.max(0, state.candidates.length - PAGE_SIZE);

    state.candidates.slice(start).forEach(candidate => {
      list.appendChild(createCandidateCard(candidate));
    });
  }

  async function castVote(candidateId, voteType, button) {
    if (!candidateId) return;

    if (hasVotedLocally(candidateId)) {
      showToast("本小时内你已经投过票啦，请下一个 UTC 小时再来。", "error");
      return;
    }

    const confirmed = window.confirm(
      voteType === "up"
        ? "确认给这位候选人投赞成票？"
        : "确认给这位候选人投反对票？"
    );

    if (!confirmed) return;

    if (button) button.disabled = true;

    try {
      const data = await request(`${API}/${encodeURIComponent(candidateId)}/vote`, {
        method: "POST",
        body: JSON.stringify({ vote_type: voteType })
      });

      rememberVoteLocally(candidateId, voteType);

      const message =
        data?.message ||
        (voteType === "up" ? "赞成票已提交。" : "反对票已提交。");

      showToast(message, "success");

      await loadCandidates({ reset: true });

      if (state.detail?.id === candidateId) {
        await openDetail(candidateId, { keepOpen: true });
      }
    } catch (error) {
      showToast(error.message, "error");
      if (button) button.disabled = false;
    }
  }

  async function createCandidate(event) {
    event.preventDefault();

    const form = $("#create-form");
    const submit = $("#create-submit");
    const name = $("#candidate-name").value.trim();
    const bio = $("#candidate-bio").value.trim();
    const avatarUrl = $("#candidate-avatar").value.trim();

    if (Array.from(name).length < 2 || Array.from(name).length > 30) {
      showToast("候选人姓名必须为 2—30 个字符。", "error");
      return;
    }

    if (Array.from(bio).length < 1 || Array.from(bio).length > 100) {
      showToast("竞选宣言必须为 1—100 个字符。", "error");
      return;
    }

    if (!avatarUrl.startsWith("https://")) {
      showToast("头像地址必须以 https:// 开头。", "error");
      return;
    }

    submit.disabled = true;
    submit.textContent = "正在提交……";

    try {
      await request(API, {
        method: "POST",
        body: JSON.stringify({
          name,
          bio,
          avatar_url: avatarUrl
        })
      });

      form.reset();
      showToast("参选申请已提交，候选人档案已公示！");
      state.sort = "new";
      $("#sort-select").value = "new";
      await loadCandidates({ reset: true });
      $("#candidates").scrollIntoView({ behavior: "smooth" });
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      submit.disabled = false;
      submit.textContent = "提交参选申请";
    }
  }

  function getCommentArray(data) {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.comments)) return data.comments;
    if (Array.isArray(data?.items)) return data.items;
    return [];
  }

  function renderComments(comments, container) {
    container.replaceChildren();

    if (!comments.length) {
      container.appendChild(
        element("div", "comment-empty", "目前还没有评论，来发表第一条意见吧。")
      );
      return;
    }

    comments.forEach(comment => {
      const item = element("article", "comment-item");
      const meta = element("div", "comment-meta");

      meta.appendChild(
        element("strong", "", comment.nickname || "匿名群众")
      );
      meta.appendChild(
        element("span", "", formatDate(comment.created_at))
      );

      item.appendChild(meta);
      item.appendChild(
        element("p", "comment-body", comment.content || "")
      );
      container.appendChild(item);
    });
  }

  async function loadComments(candidateId, container) {
    try {
      const params = new URLSearchParams({
        page: String(state.commentsPage),
        limit: "20"
      });

      const data = await request(
        `${API}/${encodeURIComponent(candidateId)}/comments?${params.toString()}`
      );

      renderComments(getCommentArray(data), container);
    } catch (error) {
      container.replaceChildren(
        element("div", "comment-empty", `评论读取失败：${error.message}`)
      );
    }
  }

  async function submitComment(candidateId, form, commentsContainer) {
    const nicknameInput = $('input[name="nickname"]', form);
    const contentInput = $('textarea[name="content"]', form);
    const submit = $('button[type="submit"]', form);

    const nickname = nicknameInput.value.trim();
    const content = contentInput.value.trim();

    if (!nickname || Array.from(nickname).length > 20) {
      showToast("昵称必须填写，最多 20 个字符。", "error");
      return;
    }

    if (!content || Array.from(content).length > 200) {
      showToast("评论必须填写，最多 200 个字符。", "error");
      return;
    }

    submit.disabled = true;

    try {
      await request(`${API}/${encodeURIComponent(candidateId)}/comments`, {
        method: "POST",
        body: JSON.stringify({ nickname, content })
      });

      contentInput.value = "";
      showToast("评论已提交，感谢参与。");
      state.commentsPage = 1;
      await loadComments(candidateId, commentsContainer);
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      submit.disabled = false;
    }
  }

  async function shareCandidate(candidate) {
    const url = `${window.location.origin}${window.location.pathname}#candidate=${encodeURIComponent(candidate.id)}`;
    const shareData = {
      title: `${candidate.name} · 校长选举委员会`,
      text: `来看看这位候选人的校园竞选档案！`,
      url
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        showToast("候选人链接已复制。");
      } else {
        window.prompt("复制候选人链接：", url);
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        showToast("分享失败，请稍后再试。", "error");
      }
    }
  }

  async function openDetail(candidateId, options = {}) {
    const modal = $("#detail-modal");
    const content = $("#detail-content");

    content.replaceChildren(element("div", "loading-state", "正在调取候选人详细档案……"));
    modal.hidden = false;

    try {
      const data = await request(`${API}/${encodeURIComponent(candidateId)}`);
      const candidate = data?.candidate || data;

      if (!candidate || !candidate.id) {
        throw new Error("没有找到这位候选人的档案。");
      }

      state.detail = candidate;
      state.commentsPage = 1;

      const name = candidate.name || "未命名候选人";
      const up = number(candidate.upvote_count);
      const down = number(candidate.downvote_count);
      const net = up - down;
      const status = getStatus(candidate);

      content.replaceChildren();

      const header = element("div", "detail-header");
      header.appendChild(createAvatar(candidate.avatar_url, name));

      const heading = element("div");
      heading.appendChild(element("h2", "", name));
      heading.appendChild(
        element("span", `status-pill ${status.className}`, status.text)
      );
      header.appendChild(heading);
      content.appendChild(header);

      content.appendChild(
        element("p", "detail-bio", candidate.bio || "暂无竞选宣言。")
      );

      const votes = element("div", "detail-votes");
      [
        ["赞成票", up],
        ["反对票", down],
        ["净支持度", net]
      ].forEach(([label, value]) => {
        const cell = element("div");
        cell.appendChild(element("span", "", label));
        cell.appendChild(element("strong", "", value));
        votes.appendChild(cell);
      });
      content.appendChild(votes);

      const actions = element("div", "detail-actions");

      const upButton = element("button", "button button-red", "👍 投赞成票");
      upButton.type = "button";
      upButton.addEventListener("click", () => castVote(candidateId, "up", upButton));

      const downButton = element("button", "button button-outline", "👎 投反对票");
      downButton.type = "button";
      downButton.addEventListener("click", () => castVote(candidateId, "down", downButton));

      if (hasVotedLocally(candidateId)) {
        upButton.disabled = true;
        downButton.disabled = true;
      }

      actions.append(upButton, downButton);
      content.appendChild(actions);

      const shareButton = element("button", "button button-outline", "分享候选人档案");
      shareButton.type = "button";
      shareButton.style.marginTop = "10px";
      shareButton.style.width = "100%";
      shareButton.addEventListener("click", () => shareCandidate(candidate));
      content.appendChild(shareButton);

      content.appendChild(element("h3", "comments-heading", "群众意见箱"));

      const commentForm = element("form", "comment-form");

      const nickname = document.createElement("input");
      nickname.name = "nickname";
      nickname.type = "text";
      nickname.maxLength = 20;
      nickname.required = true;
      nickname.placeholder = "你的昵称（最多20字）";

      const commentText = document.createElement("textarea");
      commentText.name = "content";
      commentText.maxLength = 200;
      commentText.required = true;
      commentText.placeholder = "写下你的意见（最多200字）";

      const submit = element("button", "button button-red", "提交评论");
      submit.type = "submit";

      commentForm.append(nickname, commentText, submit);
      content.appendChild(commentForm);

      const commentsContainer = element("div", "comment-list");
      content.appendChild(commentsContainer);

      commentForm.addEventListener("submit", event => {
        event.preventDefault();
        submitComment(candidateId, commentForm, commentsContainer);
      });

      await loadComments(candidateId, commentsContainer);

      if (!options.keepOpen) {
        modal.hidden = false;
      }
    } catch (error) {
      content.replaceChildren(
        element("div", "empty-state", `档案读取失败：${error.message}`)
      );
      showToast(error.message, "error");
    }
  }

  function closeDetail() {
    $("#detail-modal").hidden = true;
    state.detail = null;

    if (window.location.hash.startsWith("#candidate=")) {
      history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }

  function updateDate() {
    const now = new Date();
    setText(
      "#current-date",
      now.toLocaleDateString("zh-CN", {
        year: "numeric",
        month: "long",
        day: "numeric"
      })
    );
  }

  function bindEvents() {
    $("#create-form").addEventListener("submit", createCandidate);

    $("#sort-select").addEventListener("change", event => {
      state.sort = event.target.value;
      loadCandidates({ reset: true });
    });

    $("#load-more").addEventListener("click", async () => {
      if (!state.hasMore || state.loading) return;
      state.page += 1;
      await loadCandidates({ reset: false });
    });

    $("#detail-modal").addEventListener("click", event => {
      if (event.target.matches("[data-close-modal]")) closeDetail();
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !$("#detail-modal").hidden) {
        closeDetail();
      }
    });

    window.addEventListener("hashchange", () => {
      const match = window.location.hash.match(/^#candidate=(.+)$/);
      if (match) {
        openDetail(decodeURIComponent(match[1]));
      }
    });
  }

  async function init() {
    updateDate();
    bindEvents();
    await loadCandidates({ reset: true });

    const match = window.location.hash.match(/^#candidate=(.+)$/);
    if (match) {
      openDetail(decodeURIComponent(match[1]));
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
