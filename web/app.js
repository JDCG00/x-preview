(() => {
  const PROFILE_KEY = "x_preview_profile_v1";
  const URL_WEIGHT = 23;
  const POST_LIMIT = 280;
  const CUTOFF_CHARS = 280;

  const state = {
    mode: "post",
    theme: "lights-out",
    width: "desktop",
    articleView: "full",
    mobileTab: "editor",
    pinned: false,
    simulateCutoff: true,
    expandedCutoff: false,
    media: [],
    coverDataUrl: "",
    currentDraft: "",
    deleteArmed: false,
    profile: {
      name: "Tu Nombre",
      handle: "tu_handle",
      verified: true,
      avatarDataUrl: "",
    },
  };

  const els = {
    workspace: document.getElementById("workspace"),
    mobileTabButtons: document.querySelectorAll("[data-mobile-tab]"),
    btnToggleDrafts: document.getElementById("btn-toggle-drafts"),
    draftsBar: document.getElementById("drafts-bar"),
    draftSelect: document.getElementById("draft-select"),
    draftName: document.getElementById("draft-name"),
    btnNew: document.getElementById("btn-new"),
    btnSave: document.getElementById("btn-save"),
    btnDelete: document.getElementById("btn-delete"),
    statusMsg: document.getElementById("status-msg"),
    modeButtons: document.querySelectorAll("[data-mode]"),
    themeButtons: document.querySelectorAll("[data-theme]"),
    widthButtons: document.querySelectorAll("[data-width]"),
    articleViewButtons: document.querySelectorAll("[data-article-view]"),
    btnToggleProfile: document.getElementById("btn-toggle-profile"),
    profilePanel: document.getElementById("profile-panel"),
    profileName: document.getElementById("profile-name"),
    profileHandle: document.getElementById("profile-handle"),
    profileVerified: document.getElementById("profile-verified"),
    avatarInput: document.getElementById("avatar-input"),
    btnClearAvatar: document.getElementById("btn-clear-avatar"),
    articleFields: document.getElementById("article-fields"),
    articleTitle: document.getElementById("article-title"),
    coverInput: document.getElementById("cover-input"),
    btnClearCover: document.getElementById("btn-clear-cover"),
    articleReadingStats: document.getElementById("article-reading-stats"),
    editorBox: document.querySelector(".editor-box"),
    lineNumbers: document.getElementById("line-numbers"),
    editorInput: document.getElementById("editor-input"),
    postMediaBar: document.getElementById("post-media-bar"),
    mediaInput: document.getElementById("media-input"),
    mediaThumbs: document.getElementById("media-thumbs"),
    charMetrics: document.getElementById("char-metrics"),
    hygieneHints: document.getElementById("hygiene-hints"),
    cutoffWrap: document.getElementById("cutoff-wrap"),
    toggleCutoff: document.getElementById("toggle-cutoff"),
    pinnedWrap: document.getElementById("pinned-wrap"),
    togglePinned: document.getElementById("toggle-pinned"),
    articleViewSwitch: document.getElementById("article-view-switch"),
    btnCopy: document.getElementById("btn-copy"),
    xViewport: document.getElementById("x-viewport"),
    previewRoot: document.getElementById("preview-root"),
  };

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function weightedLength(text) {
    if (!text) return 0;
    const urlRegex = /https?:\/\/\S+/g;
    let total = 0;
    let lastIndex = 0;
    let match;
    while ((match = urlRegex.exec(text)) !== null) {
      total += Array.from(text.slice(lastIndex, match.index)).length;
      total += URL_WEIGHT;
      lastIndex = match.index + match[0].length;
    }
    total += Array.from(text.slice(lastIndex)).length;
    return total;
  }

  function sanitizeDraftName(raw) {
    const trimmed = raw.trim().replace(/\.md$/i, "");
    const clean = trimmed.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!clean) return "";
    return `${clean.slice(0, 96)}.md`;
  }

  function setStatus(msg, timeoutMs = 3000) {
    els.statusMsg.textContent = msg;
    if (timeoutMs > 0) {
      window.clearTimeout(setStatus._timer);
      setStatus._timer = window.setTimeout(() => {
        if (els.statusMsg.textContent === msg) {
          els.statusMsg.textContent = "";
        }
      }, timeoutMs);
    }
  }

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
      if (saved && typeof saved === "object") {
        state.profile = { ...state.profile, ...saved };
      }
    } catch (_) {
      // Ignore storage errors
    }
    els.profileName.value = state.profile.name;
    els.profileHandle.value = state.profile.handle;
    els.profileVerified.checked = Boolean(state.profile.verified);
  }

  function saveProfile() {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(state.profile));
    } catch (_) {
      // Ignore storage quota errors for large avatars
    }
  }

  function formatTweetText(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(
      /(https?:\/\/[^\s<]+)|(^|[\s(])(@[a-zA-Z0-9_]{1,15})|(^|[\s(])(#[a-zA-Z0-9_áéíóúÁÉÍÓÚñÑ]+)/g,
      (full, url, mPrefix, mention, hPrefix, hashtag) => {
        if (url) {
          return `<span class="x-link">${url}</span>`;
        }
        if (mention) {
          return `${mPrefix}<span class="x-mention">${mention}</span>`;
        }
        if (hashtag) {
          return `${hPrefix}<span class="x-hashtag">${hashtag}</span>`;
        }
        return full;
      }
    );
  }

  function cutoffIndexByWeightedLength(text, limit) {
    const urlRegex = /https?:\/\/\S+/g;
    let total = 0;
    let lastIndex = 0;
    let match;

    const advancePlain = (segmentStart, segmentEnd) => {
      let i = segmentStart;
      for (const ch of text.slice(segmentStart, segmentEnd)) {
        if (total + 1 > limit) {
          return i;
        }
        total += 1;
        i += ch.length;
      }
      return null;
    };

    while ((match = urlRegex.exec(text)) !== null) {
      const cutPos = advancePlain(lastIndex, match.index);
      if (cutPos !== null) return cutPos;
      if (total + URL_WEIGHT > limit) {
        return match.index;
      }
      total += URL_WEIGHT;
      lastIndex = match.index + match[0].length;
    }

    const tailCut = advancePlain(lastIndex, text.length);
    return tailCut !== null ? tailCut : text.length;
  }

  function applyCutoff(text) {
    if (!state.simulateCutoff || state.expandedCutoff || weightedLength(text) <= CUTOFF_CHARS) {
      return { visible: text, truncated: false };
    }

    let cutIndex = cutoffIndexByWeightedLength(text, CUTOFF_CHARS);
    const slice = text.slice(0, cutIndex);
    const nextChar = text[cutIndex];
    if (nextChar && !/\s/.test(nextChar)) {
      const lastSpace = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("\n"));
      if (lastSpace > cutIndex - 40 && lastSpace > 0) {
        cutIndex = lastSpace;
      }
    }

    return {
      visible: text.slice(0, cutIndex).trimEnd(),
      truncated: true,
    };
  }

  function renderInlineMarkdown(escapedText) {
    let out = escapedText;
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return out;
  }

  function renderMarkdown(raw) {
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let inCode = false;
    let codeLines = [];
    let listType = null;
    let paraLines = [];

    const flushPara = () => {
      if (paraLines.length > 0) {
        const joined = paraLines.map((l) => renderInlineMarkdown(escapeHtml(l))).join("<br>");
        html.push(`<p>${joined}</p>`);
        paraLines = [];
      }
    };

    const closeList = () => {
      if (listType) {
        html.push(`</${listType}>`);
        listType = null;
      }
    };

    for (const line of lines) {
      if (line.trim().startsWith("```")) {
        flushPara();
        closeList();
        if (!inCode) {
          inCode = true;
          codeLines = [];
        } else {
          html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
          inCode = false;
        }
        continue;
      }

      if (inCode) {
        codeLines.push(line);
        continue;
      }

      const trimmed = line.trim();
      if (!trimmed) {
        flushPara();
        closeList();
        continue;
      }

      if (trimmed === "---" || trimmed === "***") {
        flushPara();
        closeList();
        html.push("<hr>");
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        flushPara();
        closeList();
        const level = headingMatch[1].length;
        html.push(`<h${level}>${renderInlineMarkdown(escapeHtml(headingMatch[2]))}</h${level}>`);
        continue;
      }

      if (trimmed.startsWith("> ")) {
        flushPara();
        closeList();
        html.push(`<blockquote>${renderInlineMarkdown(escapeHtml(trimmed.slice(2)))}</blockquote>`);
        continue;
      }

      const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
      if (ulMatch) {
        flushPara();
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          html.push("<ul>");
        }
        html.push(`<li>${renderInlineMarkdown(escapeHtml(ulMatch[1]))}</li>`);
        continue;
      }

      const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
      if (olMatch) {
        flushPara();
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          html.push("<ol>");
        }
        html.push(`<li>${renderInlineMarkdown(escapeHtml(olMatch[1]))}</li>`);
        continue;
      }

      closeList();
      paraLines.push(line);
    }

    if (inCode) {
      html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    }
    flushPara();
    closeList();

    return html.join("\n") || '<p class="x-empty-note">Empieza a escribir tu artículo en Markdown...</p>';
  }

  function verifiedSvg() {
    if (!state.profile.verified) return "";
    return '<svg class="x-verified" viewBox="0 0 22 22" aria-label="Verificado"><path fill="currentColor" d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg>';
  }

  function avatarHtml() {
    if (state.profile.avatarDataUrl) {
      return `<div class="x-avatar"><img src="${escapeHtml(state.profile.avatarDataUrl)}" alt="Avatar"></div>`;
    }
    const initials = (state.profile.name || "X")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || "")
      .join("") || "X";
    return `<div class="x-avatar">${escapeHtml(initials)}</div>`;
  }

  function actionBarHtml() {
    return `
      <div class="x-actions" aria-hidden="true">
        <div class="x-action-slot"><span class="x-action-item"><svg viewBox="0 0 24 24"><path d="M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 8.129 3.64 8.129 8.13 0 2.96-1.607 5.68-4.196 7.11l-8.054 4.46v-3.69h-.067c-4.49.1-8.183-3.51-8.183-8.01zm8.005-6c-3.317 0-6.005 2.69-6.005 6 0 3.37 2.77 6.08 6.138 6.01l.351-.01h1.761v2.3l5.087-2.81c1.951-1.08 3.163-3.13 3.163-5.36 0-3.39-2.744-6.13-6.129-6.13H9.756z"/></svg><span>12</span></span></div>
        <div class="x-action-slot"><span class="x-action-item"><svg viewBox="0 0 24 24"><path d="M4.5 3.88l4.432 4.14-1.364 1.46L5.5 7.55V16c0 1.1.896 2 2 2H13v2H7.5c-2.209 0-4-1.79-4-4V7.55L1.432 9.48.068 8.02 4.5 3.88zM16.5 6H11V4h5.5c2.209 0 4 1.79 4 4v8.45l2.068-1.93 1.364 1.46-4.432 4.14-4.432-4.14 1.364-1.46 2.068 1.93V8c0-1.1-.896-2-2-2z"/></svg><span>8</span></span></div>
        <div class="x-action-slot"><span class="x-action-item"><svg viewBox="0 0 24 24"><path d="M16.697 5.5c-1.222-.06-2.679.51-3.89 2.16l-.805 1.09-.806-1.09C9.984 6.01 8.526 5.44 7.304 5.5c-1.243.07-2.349.78-2.91 1.91-.552 1.12-.633 2.78.479 4.82 1.074 1.97 3.257 4.27 7.129 6.61 3.87-2.34 6.052-4.64 7.126-6.61 1.111-2.04 1.03-3.7.477-4.82-.561-1.13-1.666-1.84-2.908-1.91z"/></svg><span>64</span></span></div>
        <div class="x-action-slot"><span class="x-action-item"><svg viewBox="0 0 24 24"><path d="M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z"/></svg><span>2.1K</span></span></div>
        <div class="x-actions-right">
          <span class="x-action-item"><svg viewBox="0 0 24 24"><path d="M4 4.5C4 3.12 5.119 2 6.5 2h11C18.881 2 20 3.12 20 4.5v18.44l-8-5.71-8 5.71V4.5zM6.5 4c-.276 0-.5.22-.5.5v14.56l6-4.29 6 4.29V4.5c0-.28-.224-.5-.5-.5h-11z"/></svg></span>
          <span class="x-action-item"><svg viewBox="0 0 24 24"><path d="M12 2.59l5.7 5.7-1.41 1.42L13 6.41V16h-2V6.41l-3.3 3.3-1.41-1.42L12 2.59zM21 15l-.02 3.51c0 1.38-1.12 2.49-2.5 2.49H5.5C4.11 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h12.98c.28 0 .5-.22.5-.5L19 15h2z"/></svg></span>
        </div>
      </div>
    `;
  }

  function mediaGridHtml(items) {
    if (!items || items.length === 0) return "";
    const count = Math.min(items.length, 4);
    const cells = items
      .slice(0, 4)
      .map((src, idx) => `<div class="x-media-cell"><img src="${escapeHtml(src)}" alt="Adjunto ${idx + 1}"></div>`)
      .join("");
    return `<div class="x-media-grid count-${count}">${cells}</div>`;
  }

  function renderTweetCard({ text, media = [], threadBadge = "", isThreadItem = false, isThreadLast = false, showConnector = false, allowCutoff = false, isPinned = false, extraHtml = "" }) {
    const cleanHandle = escapeHtml((state.profile.handle || "tu_handle").replace(/^@/, ""));
    const cleanName = escapeHtml(state.profile.name || "Tu Nombre");

    let bodyHtml = "";
    if (!text.trim() && media.length === 0 && !extraHtml) {
      bodyHtml = '<div class="x-text x-empty-note">Tu borrador aparecerá aquí en tiempo real...</div>';
    } else if (allowCutoff) {
      const cut = applyCutoff(text);
      if (cut.truncated) {
        bodyHtml = `<div class="x-text"><span>${formatTweetText(cut.visible)}</span> <button type="button" class="x-show-more" data-action="expand-cutoff">Mostrar más</button></div>`;
      } else if (state.simulateCutoff && state.expandedCutoff) {
        bodyHtml = `<div class="x-text"><span>${formatTweetText(cut.visible)}</span> <button type="button" class="x-show-more" data-action="collapse-cutoff">Mostrar menos</button></div>`;
      } else {
        bodyHtml = `<div class="x-text">${formatTweetText(cut.visible)}</div>`;
      }
    } else {
      bodyHtml = `<div class="x-text">${formatTweetText(text)}</div>`;
    }

    const classes = ["x-tweet"];
    if (isThreadItem) classes.push("is-thread-item");
    if (isThreadLast) classes.push("is-thread-last");
    if (isPinned) classes.push("has-pinned");

    const pinnedHtml = isPinned
      ? `<div class="x-pinned-row"><span class="x-pinned-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m13 21-1 2-1-2v-5H4.5v-2.29l.15-.24 2.3-3.69L6.43 6a3.5 3.5 0 0 1 3.46-4h4.24a3.5 3.5 0 0 1 3.46 4l-.54 3.78 2.46 3.93V16H13z"/></svg></span><span>Fijado</span></div>`
      : "";

    return `
      ${pinnedHtml}
      <article class="${classes.join(" ")}">
        <div class="x-avatar-col">
          ${avatarHtml()}
          ${showConnector ? '<div class="x-thread-connector"></div>' : ""}
        </div>
        <div class="x-tweet-body">
          <div class="x-tweet-header">
            <div class="x-author-meta">
              <span class="x-name">${cleanName}</span>
              ${verifiedSvg()}
              <span class="x-handle">@${cleanHandle}</span>
              <span class="x-dot">·</span>
              <span class="x-time">ahora</span>
            </div>
            <div class="x-header-right">
              ${threadBadge}
              <span class="x-more-dots" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9.27 15.28 7.98-5.92c.39-.29.95-.18 1.13.27a6.6 6.6 0 0 1-1.4 7.2 6.5 6.5 0 0 1-7.15 1.42L7.1 19.5a9 9 0 0 0 13.95-9.41h.01c-.98-4.25.24-5.95 2.75-9.42L24 .43l-3.3 3.32v-.01zm-1.65 1.44c-2.79-2.68-2.3-6.83.07-9.22a6.6 6.6 0 0 1 7.17-1.43l2.7-1.26a8.95 8.95 0 0 0-11.58.97 9.1 9.1 0 0 0-1.96 9.8c1.02 2.5-.65 4.27-2.34 6.06-.6.63-1.2 1.26-1.68 1.93z"/></svg></span>
              <span class="x-more-dots" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 12c0-1.1.9-2 2-2s2 .9 2 2-.9 2-2 2-2-.9-2-2zm9 2c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm7 0c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/></svg></span>
            </div>
          </div>
          ${bodyHtml}
          ${mediaGridHtml(media)}
          ${extraHtml}
          ${actionBarHtml()}
        </div>
      </article>
    `;
  }

  function splitThread(raw) {
    return raw
      .replace(/\r\n/g, "\n")
      .split(/\n-{3,}\n/)
      .map((part) => part.trim())
      .filter((part, idx, arr) => part.length > 0 || arr.length === 1);
  }

  function updateMetricsAndHints(raw) {
    const metrics = [];
    const hints = [];

    if (state.mode === "post") {
      const count = weightedLength(raw);
      const cls = count <= POST_LIMIT ? "metric-ok" : "metric-warn";
      const label = count <= POST_LIMIT ? "Post estándar" : "Post largo (Premium)";
      metrics.push(`<span class="metric-pill ${cls}">${count} / ${POST_LIMIT} · ${label}</span>`);
    } else if (state.mode === "thread") {
      const tweets = splitThread(raw);
      const over = tweets.filter((t) => weightedLength(t) > POST_LIMIT).length;
      const cls = over === 0 ? "metric-ok" : "metric-bad";
      metrics.push(`<span class="metric-pill ${cls}">${tweets.length} tuits en el hilo</span>`);
      if (over > 0) {
        metrics.push(`<span class="metric-pill metric-bad">${over} supera(n) los ${POST_LIMIT} chars</span>`);
      }
    } else {
      const words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
      const mins = Math.max(1, Math.ceil(words / 220));
      metrics.push(`<span class="metric-pill">${words} palabras · ~${mins} min lectura</span>`);
      els.articleReadingStats.textContent = `${words} palabras · ~${mins} min`;
    }

    if (state.mode !== "article") {
      if (/#[a-zA-Z0-9_áéíóúÁÉÍÓÚñÑ]+/.test(raw)) {
        hints.push("Aviso: evita #hashtags para no perjudicar el alcance orgánico en X.");
      }
      const firstTweet = state.mode === "thread" ? (splitThread(raw)[0] || "") : raw;
      if (/https?:\/\/\S+/.test(firstTweet)) {
        hints.push("Aviso: enlace detectado en el post principal; considera moverlo a una respuesta.");
      }
    }

    els.charMetrics.innerHTML = metrics.join("");
    els.hygieneHints.textContent = hints.join(" ");
  }

  function renderPreview() {
    const raw = els.editorInput.value;
    updateMetricsAndHints(raw);

    if (state.mode === "post") {
      els.previewRoot.innerHTML = renderTweetCard({
        text: raw,
        media: state.media,
        allowCutoff: true,
        isPinned: state.pinned,
      });
      return;
    }

    if (state.mode === "thread") {
      const tweets = splitThread(raw);
      els.previewRoot.innerHTML = tweets
        .map((tweet, index) => {
          const len = weightedLength(tweet);
          const overClass = len > POST_LIMIT ? " over" : "";
          const badge = `<span class="x-thread-badge${overClass}">${index + 1}/${tweets.length} · ${len}/${POST_LIMIT}</span>`;
          const isLast = index === tweets.length - 1;
          return renderTweetCard({
            text: tweet,
            media: index === 0 ? state.media : [],
            threadBadge: badge,
            isThreadItem: !isLast,
            isThreadLast: isLast,
            showConnector: !isLast,
            allowCutoff: false,
            isPinned: index === 0 && state.pinned,
          });
        })
        .join("");
      return;
    }

    const title = els.articleTitle.value.trim() || "Título de tu X Article";
    const cleanName = escapeHtml(state.profile.name || "Tu Nombre");
    const cleanHandle = escapeHtml((state.profile.handle || "tu_handle").replace(/^@/, ""));

    if (state.articleView === "card") {
      const plainExcerpt = raw
        .replace(/[#>*`]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 140);
      const cardHtml = `
        <div class="x-article-card">
          ${state.coverDataUrl ? `<img class="x-article-cover" src="${escapeHtml(state.coverDataUrl)}" alt="Portada">` : ""}
          <div class="x-article-card-body">
            <span class="x-article-pill">Artículo</span>
            <h3 class="x-article-card-title">${escapeHtml(title)}</h3>
            <p class="x-article-card-excerpt">${escapeHtml(plainExcerpt || "Vista previa de cómo aparece el artículo en el feed...")}</p>
          </div>
        </div>
      `;
      els.previewRoot.innerHTML = renderTweetCard({
        text: `Nuevo artículo: ${title}`,
        extraHtml: cardHtml,
      });
      return;
    }

    els.previewRoot.innerHTML = `
      <article class="x-article-full">
        ${state.coverDataUrl ? `<img class="x-article-cover" src="${escapeHtml(state.coverDataUrl)}" alt="Portada">` : ""}
        <h1 class="x-article-full-title">${escapeHtml(title)}</h1>
        <div class="x-article-byline">
          ${avatarHtml()}
          <div>
            <div class="x-author-meta">
              <span class="x-name">${cleanName}</span>
              ${verifiedSvg()}
              <span class="x-handle">@${cleanHandle}</span>
            </div>
            <div class="meta-muted">${escapeHtml(els.articleReadingStats.textContent || "Borrador")}</div>
          </div>
        </div>
        <div class="x-article-content">${renderMarkdown(raw)}</div>
      </article>
    `;
  }

  function renderMediaThumbs() {
    els.mediaThumbs.innerHTML = state.media
      .map(
        (src, idx) => `
          <div class="media-thumb">
            <img src="${escapeHtml(src)}" alt="Miniatura ${idx + 1}">
            <button type="button" data-remove-media="${idx}" aria-label="Quitar imagen">×</button>
          </div>
        `
      )
      .join("");
  }

  function addMediaFiles(files) {
    const remaining = 4 - state.media.length;
    if (remaining <= 0) {
      setStatus("Máximo 4 imágenes por post");
      return;
    }
    Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, remaining)
      .forEach((file) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            state.media.push(reader.result);
            renderMediaThumbs();
            renderPreview();
          }
        };
        reader.readAsDataURL(file);
      });
  }

  function setMode(mode) {
    state.mode = mode;
    state.expandedCutoff = false;
    els.modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const isArticle = mode === "article";
    els.articleFields.classList.toggle("hidden", !isArticle);
    els.articleViewSwitch.classList.toggle("hidden", !isArticle);
    els.postMediaBar.classList.toggle("hidden", isArticle);
    els.cutoffWrap.classList.toggle("hidden", mode !== "post");
    els.pinnedWrap.classList.toggle("hidden", isArticle);
    renderPreview();
  }

  function setTheme(theme) {
    state.theme = theme;
    els.themeButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.theme === theme));
    els.xViewport.classList.remove("theme-lights-out", "theme-dim", "theme-light");
    els.xViewport.classList.add(`theme-${theme}`);
  }

  function setWidth(width) {
    state.width = width;
    els.widthButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.width === width));
    els.xViewport.classList.remove("width-mobile", "width-desktop");
    els.xViewport.classList.add(`width-${width}`);
  }

  function setMobileTab(tab) {
    state.mobileTab = tab === "preview" ? "preview" : "editor";
    els.mobileTabButtons.forEach((btn) => {
      const active = btn.dataset.mobileTab === state.mobileTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    els.workspace.classList.remove("mobile-view-editor", "mobile-view-preview");
    els.workspace.classList.add(`mobile-view-${state.mobileTab}`);
    if (state.mobileTab === "editor") {
      updateLineNumbers();
    }
  }

  let lineMeasureEl = null;

  function ensureLineMeasure() {
    if (!lineMeasureEl) {
      lineMeasureEl = document.createElement("div");
      lineMeasureEl.className = "line-measure";
      document.body.appendChild(lineMeasureEl);
    }
    return lineMeasureEl;
  }

  function updateLineNumbers() {
    const ta = els.editorInput;
    const gutter = els.lineNumbers;
    if (!ta || !gutter) return;

    const value = ta.value.replace(/\r\n/g, "\n");
    const lines = value.split("\n");
    const cursorPos = typeof ta.selectionStart === "number" ? ta.selectionStart : 0;
    const activeLine = ta.value.slice(0, cursorPos).replace(/\r\n/g, "\n").split("\n").length - 1;

    const cs = window.getComputedStyle(ta);
    const defaultLineHeight = parseFloat(cs.lineHeight) || 22.5;
    const canMeasure = ta.clientWidth > 0;

    let measure = null;
    if (canMeasure) {
      measure = ensureLineMeasure();
      measure.style.width = `${ta.clientWidth}px`;
      measure.style.fontFamily = cs.fontFamily;
      measure.style.fontSize = cs.fontSize;
      measure.style.lineHeight = cs.lineHeight;
      measure.style.letterSpacing = cs.letterSpacing;
      measure.style.paddingLeft = cs.paddingLeft;
      measure.style.paddingRight = cs.paddingRight;
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i += 1) {
      let height = defaultLineHeight;
      if (measure) {
        measure.textContent = lines[i] || " ";
        height = Math.max(defaultLineHeight, measure.getBoundingClientRect().height);
      }
      const span = document.createElement("span");
      span.className = i === activeLine ? "line-num active" : "line-num";
      span.textContent = String(i + 1);
      span.style.height = `${height}px`;
      span.style.lineHeight = cs.lineHeight;
      fragment.appendChild(span);
    }

    gutter.replaceChildren(fragment);
    gutter.scrollTop = ta.scrollTop;
  }

  async function refreshDraftList(selectName = "") {
    try {
      const res = await fetch("/api/drafts");
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      const drafts = Array.isArray(data.drafts) ? data.drafts : [];
      const options = ['<option value="">-- Borradores (.md) --</option>'].concat(
        drafts.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`)
      );
      els.draftSelect.innerHTML = options.join("");
      if (selectName && drafts.includes(selectName)) {
        els.draftSelect.value = selectName;
      }
      return drafts;
    } catch (_) {
      setStatus("Sin conexión con el servidor");
      return [];
    }
  }

  function serializeForDraft() {
    if (state.mode === "article" && els.articleTitle.value.trim()) {
      return `# ${els.articleTitle.value.trim()}\n\n${els.editorInput.value}`;
    }
    return els.editorInput.value;
  }

  function applyLoadedDraft(name, content) {
    state.currentDraft = name;
    state.deleteArmed = false;
    els.btnDelete.textContent = "Eliminar";
    els.draftName.value = name;
    els.draftSelect.value = name;

    const normalized = content.replace(/\r\n/g, "\n");
    if (normalized.startsWith("# ") && state.mode === "article") {
      const firstNewline = normalized.indexOf("\n");
      if (firstNewline > 0) {
        els.articleTitle.value = normalized.slice(2, firstNewline).trim();
        els.editorInput.value = normalized.slice(firstNewline + 1).replace(/^\n+/, "");
      } else {
        els.articleTitle.value = normalized.slice(2).trim();
        els.editorInput.value = "";
      }
    } else {
      els.editorInput.value = normalized;
    }

    if (/\n-{3,}\n/.test(normalized) && state.mode === "post") {
      setMode("thread");
    } else {
      renderPreview();
    }
    updateLineNumbers();
  }

  async function loadDraft(name) {
    if (!name) return;
    try {
      const res = await fetch(`/api/drafts/${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error("read failed");
      const data = await res.json();
      applyLoadedDraft(data.name, data.content || "");
      setStatus(`Cargado: ${data.name}`);
    } catch (_) {
      setStatus("No se pudo abrir el borrador");
    }
  }

  async function saveDraft() {
    const cleanName = sanitizeDraftName(els.draftName.value || state.currentDraft || "borrador");
    if (!cleanName) {
      setStatus("Indica un nombre válido");
      return;
    }
    els.draftName.value = cleanName;
    try {
      const res = await fetch(`/api/drafts/${encodeURIComponent(cleanName)}`, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Requested-With": "x-preview",
        },
        body: serializeForDraft(),
      });
      if (!res.ok) throw new Error("save failed");
      state.currentDraft = cleanName;
      await refreshDraftList(cleanName);
      setStatus(`Guardado: ${cleanName}`);
    } catch (_) {
      setStatus("Error al guardar");
    }
  }

  async function deleteDraft() {
    const name = sanitizeDraftName(els.draftName.value || state.currentDraft);
    if (!name) {
      setStatus("Ningún borrador seleccionado");
      return;
    }
    if (!state.deleteArmed) {
      state.deleteArmed = true;
      els.btnDelete.textContent = "¿Confirmar?";
      window.setTimeout(() => {
        state.deleteArmed = false;
        els.btnDelete.textContent = "Eliminar";
      }, 3000);
      return;
    }

    state.deleteArmed = false;
    els.btnDelete.textContent = "Eliminar";
    try {
      const res = await fetch(`/api/drafts/${encodeURIComponent(name)}`, {
        method: "DELETE",
        headers: { "X-Requested-With": "x-preview" },
      });
      if (!res.ok) throw new Error("delete failed");
      state.currentDraft = "";
      els.draftName.value = "";
      els.editorInput.value = "";
      await refreshDraftList();
      renderPreview();
      setStatus(`Eliminado: ${name}`);
    } catch (_) {
      setStatus("No se pudo eliminar");
    }
  }

  function fallbackCopyText(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.className = "offscreen-copy";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } finally {
      document.body.removeChild(ta);
    }
    return ok;
  }

  async function copyForX() {
    let text = els.editorInput.value.trim();
    if (state.mode === "article" && els.articleTitle.value.trim()) {
      text = `${els.articleTitle.value.trim()}\n\n${text}`;
    } else if (state.mode === "thread") {
      text = splitThread(text).join("\n\n---\n\n");
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        setStatus("Copiado al portapapeles");
        return;
      }
      if (fallbackCopyText(text)) {
        setStatus("Copiado al portapapeles");
      } else {
        setStatus("No se pudo copiar");
      }
    } catch (_) {
      if (fallbackCopyText(text)) {
        setStatus("Copiado al portapapeles");
      } else {
        setStatus("No se pudo copiar");
      }
    }
  }

  function bindEvents() {
    els.mobileTabButtons.forEach((btn) => btn.addEventListener("click", () => setMobileTab(btn.dataset.mobileTab)));
    els.btnToggleDrafts.addEventListener("click", () => {
      els.draftsBar.classList.toggle("open");
    });
    els.modeButtons.forEach((btn) => btn.addEventListener("click", () => setMode(btn.dataset.mode)));
    els.themeButtons.forEach((btn) => btn.addEventListener("click", () => setTheme(btn.dataset.theme)));
    els.widthButtons.forEach((btn) => btn.addEventListener("click", () => setWidth(btn.dataset.width)));
    els.articleViewButtons.forEach((btn) =>
      btn.addEventListener("click", () => {
        state.articleView = btn.dataset.articleView;
        els.articleViewButtons.forEach((b) => b.classList.toggle("active", b === btn));
        renderPreview();
      })
    );

    els.editorInput.addEventListener("input", () => {
      renderPreview();
      updateLineNumbers();
    });
    els.editorInput.addEventListener("scroll", () => {
      els.lineNumbers.scrollTop = els.editorInput.scrollTop;
    });
    els.editorInput.addEventListener("keyup", updateLineNumbers);
    els.editorInput.addEventListener("click", updateLineNumbers);
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(updateLineNumbers).observe(els.editorInput);
    }
    els.articleTitle.addEventListener("input", renderPreview);

    els.toggleCutoff.addEventListener("change", () => {
      state.simulateCutoff = els.toggleCutoff.checked;
      state.expandedCutoff = false;
      renderPreview();
    });

    els.togglePinned.addEventListener("change", () => {
      state.pinned = els.togglePinned.checked;
      renderPreview();
    });

    els.previewRoot.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-action]");
      if (!btn) return;
      if (btn.dataset.action === "expand-cutoff") {
        state.expandedCutoff = true;
        renderPreview();
      } else if (btn.dataset.action === "collapse-cutoff") {
        state.expandedCutoff = false;
        renderPreview();
      }
    });

    els.btnToggleProfile.addEventListener("click", () => {
      els.profilePanel.classList.toggle("hidden");
    });

    const onProfileChange = () => {
      state.profile.name = els.profileName.value || "Tu Nombre";
      state.profile.handle = (els.profileHandle.value || "tu_handle").replace(/^@/, "");
      state.profile.verified = els.profileVerified.checked;
      saveProfile();
      renderPreview();
    };
    els.profileName.addEventListener("input", onProfileChange);
    els.profileHandle.addEventListener("input", onProfileChange);
    els.profileVerified.addEventListener("change", onProfileChange);

    els.avatarInput.addEventListener("change", () => {
      const file = els.avatarInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          state.profile.avatarDataUrl = reader.result;
          saveProfile();
          renderPreview();
        }
      };
      reader.readAsDataURL(file);
    });

    els.btnClearAvatar.addEventListener("click", () => {
      state.profile.avatarDataUrl = "";
      els.avatarInput.value = "";
      saveProfile();
      renderPreview();
    });

    els.coverInput.addEventListener("change", () => {
      const file = els.coverInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          state.coverDataUrl = reader.result;
          els.btnClearCover.classList.remove("hidden");
          renderPreview();
        }
      };
      reader.readAsDataURL(file);
    });

    els.btnClearCover.addEventListener("click", () => {
      state.coverDataUrl = "";
      els.coverInput.value = "";
      els.btnClearCover.classList.add("hidden");
      renderPreview();
    });

    els.mediaInput.addEventListener("change", () => {
      if (els.mediaInput.files) addMediaFiles(els.mediaInput.files);
      els.mediaInput.value = "";
    });

    els.mediaThumbs.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-remove-media]");
      if (!btn) return;
      const idx = Number(btn.dataset.removeMedia);
      state.media.splice(idx, 1);
      renderMediaThumbs();
      renderPreview();
    });

    els.editorInput.addEventListener("paste", (ev) => {
      const items = ev.clipboardData?.files;
      if (items && items.length > 0 && state.mode !== "article") {
        addMediaFiles(items);
      }
    });

    els.editorBox.addEventListener("dragover", (ev) => {
      ev.preventDefault();
      if (state.mode !== "article") els.editorBox.classList.add("drag-over");
    });

    els.editorBox.addEventListener("dragleave", () => {
      els.editorBox.classList.remove("drag-over");
    });

    els.editorBox.addEventListener("drop", (ev) => {
      ev.preventDefault();
      els.editorBox.classList.remove("drag-over");
      if (ev.dataTransfer?.files && state.mode !== "article") {
        addMediaFiles(ev.dataTransfer.files);
      }
    });

    els.draftSelect.addEventListener("change", () => {
      if (els.draftSelect.value) {
        loadDraft(els.draftSelect.value);
        els.draftsBar.classList.remove("open");
      }
    });

    els.btnNew.addEventListener("click", () => {
      state.currentDraft = "";
      state.media = [];
      state.coverDataUrl = "";
      els.draftSelect.value = "";
      els.draftName.value = "";
      els.articleTitle.value = "";
      els.editorInput.value = "";
      els.btnClearCover.classList.add("hidden");
      renderMediaThumbs();
      renderPreview();
      updateLineNumbers();
      els.editorInput.focus();
    });

    els.btnSave.addEventListener("click", saveDraft);
    els.btnDelete.addEventListener("click", deleteDraft);
    els.btnCopy.addEventListener("click", copyForX);
  }

  async function init() {
    loadProfile();
    bindEvents();
    const initialTab = new URLSearchParams(window.location.search).get("tab");
    if (initialTab === "preview") {
      setMobileTab("preview");
    }
    const drafts = await refreshDraftList();
    if (drafts.length > 0) {
      await loadDraft(drafts[0]);
    } else {
      renderPreview();
      updateLineNumbers();
    }
  }

  init();
})();
