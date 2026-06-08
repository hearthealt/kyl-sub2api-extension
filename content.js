(async function () {
  "use strict";

  const START_URL = "https://invite.kyl23333.xyz";
  const DEFAULT_SUB2API_URL = "https://sub2api.kunstone.com";
  const DEFAULT_MODELS = "gpt-5.4,gpt-5.5";
  const DISPLAY_TIMEZONE = "Asia/Shanghai";

  const TARGET_HOSTS = new Set([
    "invite.kyl23333.xyz",
    "chatgpt.com",
    "www.chatgpt.com",
    "auth.openai.com",
    "auth0.openai.com",
    "accounts.openai.com",
    "external.auth.openai.com",
    "oauth.luminet.cn",
    "oauth.kyl23333.xyz",
    "localhost",
    "127.0.0.1",
  ]);

  const OPENAI_AUTH_HOSTS = new Set([
    "chatgpt.com",
    "www.chatgpt.com",
    "auth.openai.com",
    "auth0.openai.com",
    "accounts.openai.com",
    "external.auth.openai.com",
    "oauth.luminet.cn",
  ]);

  const STORE = {
    enabled: "kyl_auto_enabled",
    selectedEmail: "kyl_selected_offer_email",
    selectedDomain: "kyl_selected_offer_domain",
    selectedAccountEmail: "kyl_selected_account_email",
    offerEntryClicked: "kyl_offer_entry_clicked",
    kylLoginSubmitted: "kyl_login_submitted",
    kylLoginDone: "kyl_login_done",
    sub2apiOAuthStarted: "kyl_sub2api_oauth_started",
    oauthUrl: "kyl_sub2api_oauth_url",
    oauthState: "kyl_sub2api_oauth_state",
    sessionId: "kyl_sub2api_session_id",
    callbackUrl: "kyl_sub2api_callback_url",
    callbackProcessing: "kyl_sub2api_callback_processing",
    callbackFailed: "kyl_sub2api_callback_failed",
    createdAccountId: "kyl_sub2api_created_account_id",
    createdAccounts: "kyl_created_accounts",
    runTotal: "kyl_run_total",
    runCompleted: "kyl_run_completed",
    flowStartedAt: "kyl_flow_started_at",
    batchStartedAt: "kyl_batch_started_at",
    batchFinishedAt: "kyl_batch_finished_at",
    runStartedAt: "kyl_run_started_at",
    settings: "kyl_sub2api_settings",
    panelOpen: "kyl_panel_open",
    logs: "kyl_sub2api_logs",
  };

  const DEFAULT_SETTINGS = {
    sub2apiUrl: DEFAULT_SUB2API_URL,
    sub2apiApiKey: "",
    offerDomain: "",
    models: DEFAULT_MODELS,
    concurrency: 1,
    priority: 1,
    groupIds: "",
  };

  const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const CONTINUE_PATTERN = /continue|next|submit|sign\s*in|log\s*in|confirm|继续|下一步|提交|确认|确定|登录/i;
  const ANOTHER_ACCOUNT_PATTERN = /another|different|other|switch|换(?:一个)?账号|其他(?:帐户|账户|账号)|其它(?:帐户|账户|账号)|另一个(?:帐户|账户|账号)|登录(?:至|到)?另一个/i;
  const SIGNIN_CONSENT_PATTERN = /批准登录|批准|同意|允许|authorize|approve|allow|consent|continue|继续/i;
  const CHATGPT_CONSENT_PATTERN = /continue|继续|允许|同意|authorize|approve|确认|确定/i;
  const INVITE_WAIT_TIMEOUT_MS = 5 * 60 * 1000;
  const FLOW_LOG_LIMIT = 160;
  const STEP_LABELS = [
    "",
    "第一步",
    "第二步",
    "第三步",
    "第四步",
    "第五步",
    "第六步",
    "第七步",
    "第八步",
    "第九步",
    "第十步",
    "第十一步",
    "第十二步",
  ];

  const FLOW_STEP = {
    start: 0,
    invite: 2,
    offerEntry: 3,
    provider: 4,
    accountList: 5,
    accountPick: 6,
    accountLogin: 6,
    kylDone: 7,
    sub2apiOAuth: 8,
    finalCallback: 9,
    createAccount: 10,
    complete: 10,
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function getValue(key, fallback) {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const result = await chrome.storage.local.get(key);
      return Object.prototype.hasOwnProperty.call(result, key) ? result[key] : fallback;
    }
    if (typeof GM_getValue === "function") return GM_getValue(key, fallback);
    if (typeof GM !== "undefined" && typeof GM.getValue === "function") {
      return GM.getValue(key, fallback);
    }
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  async function setValue(key, value) {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
      return;
    }
    if (typeof GM_setValue === "function") return GM_setValue(key, value);
    if (typeof GM !== "undefined" && typeof GM.setValue === "function") {
      return GM.setValue(key, value);
    }
    localStorage.setItem(key, JSON.stringify(value));
  }

  async function deleteValue(key) {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      await chrome.storage.local.remove(key);
      return;
    }
    if (typeof GM_deleteValue === "function") return GM_deleteValue(key);
    if (typeof GM !== "undefined" && typeof GM.deleteValue === "function") {
      return GM.deleteValue(key);
    }
    localStorage.removeItem(key);
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => {
      if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
        reject(new Error("当前环境不支持 chrome.runtime.sendMessage。"));
        return;
      }
      chrome.runtime.sendMessage(message, (response) => {
        const runtimeError = chrome.runtime.lastError;
        if (runtimeError) {
          reject(new Error(runtimeError.message || "扩展后台通信失败。"));
          return;
        }
        if (response?.ok === false) {
          reject(new Error(response.error || "扩展后台请求失败。"));
          return;
        }
        resolve(response?.data);
      });
    });
  }

  function textOf(node) {
    return (node?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function getActionText(el) {
    return [
      el?.textContent,
      el?.value,
      el?.getAttribute?.("aria-label"),
      el?.getAttribute?.("title"),
      el?.getAttribute?.("data-testid"),
      el?.getAttribute?.("data-action-name"),
    ]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isVisibleElement(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== "none"
      && style.visibility !== "hidden"
      && rect.width > 0
      && rect.height > 0;
  }

  function isActionEnabled(el) {
    if (!el) return false;
    return !el.disabled
      && el.getAttribute("aria-disabled") !== "true"
      && !el.classList.contains("disabled");
  }

  function getElementWindow(el) {
    return el?.ownerDocument?.defaultView || window;
  }

  function getElementCenter(el) {
    const rect = el.getBoundingClientRect();
    return {
      clientX: Math.round(rect.left + rect.width / 2),
      clientY: Math.round(rect.top + rect.height / 2),
    };
  }

  function dispatchMouseLikeEvent(el, type, extra = {}) {
    const win = getElementWindow(el);
    const EventCtor = win?.MouseEvent || MouseEvent;
    const point = getElementCenter(el);
    const init = {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 0,
      buttons: type === "mousedown" ? 1 : 0,
      detail: type === "click" ? 1 : 0,
      ...point,
      ...extra,
    };

    try {
      el.dispatchEvent(new EventCtor(type, { ...init, view: win }));
    } catch {
      // Some userscript sandboxes expose a Window wrapper that MouseEvent rejects.
      // The view field is optional for these synthetic clicks, so retry without it.
      el.dispatchEvent(new EventCtor(type, init));
    }
  }

  function clickElement(el) {
    if (!el) return false;
    el.scrollIntoView({ block: "center", inline: "center" });
    try {
      el.focus({ preventScroll: true });
    } catch {
      if (typeof el.focus === "function") el.focus();
    }
    dispatchMouseLikeEvent(el, "mouseover");
    dispatchMouseLikeEvent(el, "mousemove");
    dispatchMouseLikeEvent(el, "mousedown");
    dispatchMouseLikeEvent(el, "mouseup");
    el.click();
    return true;
  }

  function fillInput(input, value) {
    input.focus();
    const proto = input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function randomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function getEmailDomain(email) {
    const at = String(email || "").indexOf("@");
    return at >= 0 ? email.slice(at + 1).trim().toLowerCase() : "";
  }

  function normalizeOfferDomain(value) {
    const input = String(value || "").trim().toLowerCase();
    if (!input) return "";
    if (input.includes("@")) return getEmailDomain(input);
    return input.replace(/^@+/, "").trim();
  }

  function extractEmail(text) {
    return (String(text || "").match(EMAIL_PATTERN)?.[0] || "").trim();
  }

  function findByText(selector, expectedText) {
    const expected = expectedText.trim();
    return [...document.querySelectorAll(selector)].find((el) => textOf(el).includes(expected));
  }

  function findActionByPattern(pattern, root = document, options = {}) {
    const { allowDisabled = false } = options;
    const candidates = root.querySelectorAll(
      "button, a[href], [role='button'], [role='link'], input[type='button'], input[type='submit']"
    );
    return [...candidates].find((el) => {
      if (!isVisibleElement(el)) return false;
      if (!allowDisabled && !isActionEnabled(el)) return false;
      return pattern.test(getActionText(el));
    }) || null;
  }

  function waitFor(predicate, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const started = Date.now();

      const check = () => {
        try {
          const result = predicate();
          if (result) {
            observer.disconnect();
            clearInterval(timer);
            resolve(result);
            return;
          }
        } catch (error) {
          observer.disconnect();
          clearInterval(timer);
          reject(error);
          return;
        }

        if (Date.now() - started > timeoutMs) {
          observer.disconnect();
          clearInterval(timer);
          reject(new Error("Timed out waiting for page element."));
        }
      };

      const observer = new MutationObserver(check);
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      const timer = setInterval(check, 500);
      check();
    });
  }

  function isHumanVerificationLikely() {
    const text = textOf(document.body || document.documentElement).toLowerCase();
    const title = String(document.title || "").toLowerCase();
    return /cloudflare|turnstile|checking your browser|verify you are human|just a moment|正在验证|人机验证|请完成验证|安全检查|验证您是真人/i.test(`${title} ${text}`)
      || Boolean(document.querySelector("iframe[src*='turnstile'], iframe[src*='challenges.cloudflare'], input[name='cf-turnstile-response'], .cf-turnstile"));
  }

  async function waitForTurnstileCompletion(timeoutMs = 30000) {
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      // 检查验证是否已完成
      const responseInput = document.querySelector("input[name='cf-turnstile-response']");
      if (responseInput && responseInput.value) {
        return true; // 验证已完成
      }

      // 检查成功提示
      const successElement = document.querySelector("#TQpKs1, #challenge-success-text");
      if (successElement && successElement.style.display !== "none") {
        return true;
      }

      // 检查是否已经离开验证页面
      if (!isHumanVerificationLikely()) {
        return true;
      }

      await sleep(500);
    }

    return false; // 超时
  }

  async function attemptAutoSolveTurnstile() {
    try {
      // Turnstile 通常会自动完成，我们只需要等待
      const iframe = document.querySelector("iframe[src*='turnstile'], iframe[src*='challenges.cloudflare']");
      if (iframe) {
        // 确保 iframe 可见并加载
        iframe.scrollIntoView({ block: "center" });
        await sleep(1000);
      }

      // 尝试点击验证区域（某些情况下需要交互）
      const turnstileWidget = document.querySelector(".cf-turnstile, [id^='cf-chl-widget']");
      if (turnstileWidget && isVisibleElement(turnstileWidget)) {
        try {
          clickElement(turnstileWidget);
        } catch (e) {
          // 忽略点击错误
        }
      }

      // 等待验证完成
      return await waitForTurnstileCompletion(30000);
    } catch (error) {
      console.warn("[KylAuto] Auto-solve Turnstile failed:", error);
      return false;
    }
  }

  async function waitForInviteElement(predicate, description, timeoutMs = INVITE_WAIT_TIMEOUT_MS) {
    const startedAt = Date.now();
    let challengeLogged = false;
    let lastHeartbeatAt = 0;
    let autoSolveAttempted = false;

    while (Date.now() - startedAt < timeoutMs) {
      const result = predicate();
      if (result) return result;

      const now = Date.now();
      if (isHumanVerificationLikely()) {
        if (!challengeLogged) {
          challengeLogged = true;
          lastHeartbeatAt = now;
          await logStep(FLOW_STEP.invite, `检测到人机验证/安全检查，正在尝试自动完成...`, "warn");
          await setStatus(`${getStepLabel(1)}：正在处理人机验证。`);
        }

        // 尝试自动解决验证（只尝试一次）
        if (!autoSolveAttempted) {
          autoSolveAttempted = true;
          await logStep(FLOW_STEP.invite, `正在自动处理 Cloudflare Turnstile 验证...`, "info");
          const solved = await attemptAutoSolveTurnstile();
          if (solved) {
            await logStep(FLOW_STEP.invite, `人机验证已自动完成，继续执行。`, "ok");
            await sleep(1000); // 等待页面更新
          } else {
            await logStep(FLOW_STEP.invite, `自动验证超时，请手动完成验证；完成后脚本会继续等待 ${description}。`, "warn");
          }
        } else if (now - lastHeartbeatAt > 15000) {
          // 定期输出等待日志
          lastHeartbeatAt = now;
          const seconds = Math.round((now - startedAt) / 1000);
          await logStep(FLOW_STEP.invite, `仍在等待人机验证完成，已等待 ${seconds}s。`, "info");
        }
      } else if (now - lastHeartbeatAt > 15000) {
        lastHeartbeatAt = now;
        const seconds = Math.round((now - startedAt) / 1000);
        await logStep(FLOW_STEP.invite, `仍在等待 ${description}，已等待 ${seconds}s。首次打开 invite 较慢时这是正常现象。`, "info");
      }

      await sleep(500);
    }

    throw new Error(`等待 ${description} 超时。若页面有人机验证，请手动完成后重新点击开始。`);
  }

  function formatTime(ts = Date.now()) {
    const date = new Date(ts);
    const pad = (value) => String(value).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function getStepLabel(step) {
    const numeric = Math.trunc(Number(step));
    if (!Number.isFinite(numeric) || numeric <= 0) return "开始";
    return STEP_LABELS[numeric] || `第 ${numeric} 步`;
  }

  async function getLogs() {
    const logs = await getValue(STORE.logs, []);
    return Array.isArray(logs) ? logs : [];
  }

  function getLogDedupeKey(message, level = "info") {
    const text = String(message || "").trim();
    if (!text) return "";
    if (level === "error" || level === "ok") return "";

    const step = text.match(/^(开始|第[一二三四五六七八九十]+步)：/)?.[1] || "";
    const normalized = text
      .replace(/已等待 \d+s/g, "已等待 Ns")
      .replace(/候选：账号项 \d+，登录按钮 \d+，邮箱标题 \d+，iframe \d+。/g, "候选诊断。")
      .replace(/session_id=[A-Za-z0-9._-]+\.{3}/g, "session_id=...")
      .replace(/https?:\/\/localhost:[^\s，。]+/g, "localhost-callback")
      .replace(/https?:\/\/127\.0\.0\.1:[^\s，。]+/g, "localhost-callback");

    if (/仍在等待|正在等待|继续等待|等待继续跳转|当前 callback/.test(normalized)) {
      return `${step}:${normalized.replace(/已等待 Ns/g, "已等待")}`;
    }
    return "";
  }

  async function addLog(message, level = "info") {
    const logs = await getLogs();
    const normalizedMessage = String(message || "").trim();
    const entry = {
      ts: Date.now(),
      time: formatTime(),
      level,
      message: normalizedMessage,
    };
    const dedupeKey = getLogDedupeKey(normalizedMessage, level);
    const normalizedLogs = Array.isArray(logs) ? [...logs] : [];
    if (dedupeKey) {
      const existingIndex = normalizedLogs.findLastIndex((item) => item?.dedupeKey === dedupeKey);
      if (existingIndex >= 0) {
        normalizedLogs.splice(existingIndex, 1);
        await setValue(STORE.logs, [...normalizedLogs, { ...entry, dedupeKey }].slice(-FLOW_LOG_LIMIT));
        console.log("[KylAuto]", entry.message);
        return entry;
      }
      entry.dedupeKey = dedupeKey;
    }
    const nextLogs = [...normalizedLogs, entry].slice(-FLOW_LOG_LIMIT);
    await setValue(STORE.logs, nextLogs);
    console.log("[KylAuto]", entry.message);
    return entry;
  }

  async function logStep(step, message, level = "info") {
    return addLog(`${getStepLabel(step)}：${message}`, level);
  }

  async function setStepStatus(step, message, level = "info") {
    const full = `${getStepLabel(step)}：${message}`;
    await setStatus(full, { log: false });
    await addLog(full, level);
  }

  async function getSettings() {
    const saved = await getValue(STORE.settings, {});
    return {
      ...DEFAULT_SETTINGS,
      ...(saved && typeof saved === "object" ? saved : {}),
    };
  }

  async function saveSettings(settings) {
    await setValue(STORE.settings, {
      sub2apiUrl: String(settings.sub2apiUrl || DEFAULT_SUB2API_URL).trim(),
      sub2apiApiKey: String(settings.sub2apiApiKey || "").trim(),
      offerDomain: normalizeOfferDomain(settings.offerDomain),
      models: normalizeModelsText(settings.models),
      concurrency: normalizeConcurrency(settings.concurrency),
      priority: normalizePriority(settings.priority),
      groupIds: normalizeGroupIdsText(settings.groupIds),
    });
  }

  function normalizeSub2ApiUrl(rawUrl) {
    const input = (rawUrl || "").trim() || DEFAULT_SUB2API_URL;
    const withProtocol = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const parsed = new URL(withProtocol);
    parsed.hash = "";

    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    const basePathMatch = normalizedPath.match(/^(.*?)(?:\/admin(?:\/.*)?|\/api\/v1(?:\/.*)?)$/i);
    parsed.pathname = basePathMatch
      ? (basePathMatch[1] || "/")
      : (normalizedPath || "/");

    return parsed.toString().replace(/\/$/, "");
  }

  function normalizeSub2ApiApiRoot(rawUrl) {
    const baseUrl = normalizeSub2ApiUrl(rawUrl);
    const parsed = new URL(baseUrl);
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    parsed.pathname = normalizedPath ? `${normalizedPath}/api/v1` : "/api/v1";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  }

  function normalizeNavigationUrl(rawUrl) {
    const parsed = new URL(String(rawUrl || "").trim(), location.href);
    parsed.hash = "";
    return parsed.toString();
  }

  function isCurrentNavigationTarget(rawUrl) {
    try {
      return normalizeNavigationUrl(location.href) === normalizeNavigationUrl(rawUrl);
    } catch {
      return false;
    }
  }

  async function navigateTo(rawUrl, step = 0, description = "打开页面") {
    const target = String(rawUrl || "").trim();
    if (!target) throw new Error("跳转链接为空。");
    if (isCurrentNavigationTarget(target)) {
      await logStep(step, `${description}：当前已在目标页面，跳过重复打开。`);
      return false;
    }
    location.assign(target);
    return true;
  }

  async function openInviteAndContinue(step = 1, description = "打开 Kyl Invite") {
    const navigated = await navigateTo(START_URL, step, description);
    if (!navigated && location.hostname === "invite.kyl23333.xyz") {
      await handleInvitePage();
    }
  }

  async function startSub2ApiOAuthAfterKylLogin() {
    const selectedEmail = await getSelectedOAuthEmail();
    if (!selectedEmail) {
      await setStepStatus(FLOW_STEP.sub2apiOAuth, "Kyl 登录已完成，但没有第六步记录的完整账号邮箱，停止生成 SUB2API OAuth。", "error");
      throw new Error("Missing selected Kyl account email before SUB2API OAuth.");
    }
    const generated = await generateAuthUrl(FLOW_STEP.sub2apiOAuth);
    await setValue(STORE.sub2apiOAuthStarted, true);
    await setStepStatus(FLOW_STEP.sub2apiOAuth, `Kyl 登录已完成，后续 OAuth 固定使用第六步账号：${selectedEmail}。正在打开 SUB2API OpenAI OAuth 授权页。`);
    await sendRuntimeMessage({ type: "KYLAUTO_START_CALLBACK_WATCH" }).catch((error) => {
      console.warn("[KylAuto]", error);
    });
    await navigateTo(generated.oauthUrl, FLOW_STEP.sub2apiOAuth, "打开 SUB2API OpenAI OAuth 授权页");
  }

  async function getSelectedOAuthEmail() {
    return await getValue(STORE.selectedAccountEmail, "");
  }

  function buildSub2ApiApiUrl(settings, path) {
    const root = normalizeSub2ApiApiRoot(settings.sub2apiUrl).replace(/\/+$/, "");
    const normalizedPath = String(path || "").replace(/^\/+/, "");
    return `${root}/${normalizedPath}`;
  }

  function parseListText(value = "") {
    return [...new Set(
      String(value || "")
        .split(/[\s,，\n]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    )];
  }

  function normalizeModelsText(value = "") {
    const models = parseListText(value || DEFAULT_MODELS);
    return models.length ? models.join(",") : DEFAULT_MODELS;
  }

  function buildModelMapping(settings) {
    return normalizeModelsText(settings.models)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .reduce((mapping, model) => {
        mapping[model] = model;
        return mapping;
      }, {});
  }

  function normalizeConcurrency(value) {
    const numeric = Math.trunc(Number(value));
    if (!Number.isFinite(numeric) || numeric < 0) return 1;
    return Math.min(numeric, 999999);
  }

  function normalizePriority(value) {
    const numeric = Math.trunc(Number(value));
    if (!Number.isFinite(numeric) || numeric < 0) return 1;
    return Math.min(numeric, 999999);
  }

  function parseGroupIds(value = "") {
    return String(value || "")
      .split(/[\s,，]+/)
      .map((item) => Math.trunc(Number(item)))
      .filter((item) => Number.isFinite(item) && item > 0);
  }

  function normalizeGroupIdsText(value = "") {
    return [...new Set(parseGroupIds(value))].join(",");
  }

  function extractOAuthState(rawUrl = "") {
    try {
      return new URL(String(rawUrl || "").trim()).searchParams.get("state") || "";
    } catch {
      return "";
    }
  }

  function isLocalhostOAuthCallbackUrl(rawUrl = "") {
    try {
      const parsed = new URL(String(rawUrl || "").trim());
      return ["http:", "https:"].includes(parsed.protocol)
        && ["localhost", "127.0.0.1"].includes(parsed.hostname)
        && parsed.pathname === "/auth/callback"
        && Boolean(parsed.searchParams.get("code"))
        && Boolean(parsed.searchParams.get("state"));
    } catch {
      return false;
    }
  }

  function parseLocalhostCallback(rawUrl = "") {
    let parsed = null;
    try {
      parsed = new URL(String(rawUrl || "").trim());
    } catch {
      throw new Error("回调 URL 不是合法链接。");
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("回调 URL 协议不正确。");
    }
    if (!["localhost", "127.0.0.1"].includes(parsed.hostname)) {
      throw new Error("只接受 localhost / 127.0.0.1 回调地址。");
    }
    if (parsed.pathname !== "/auth/callback") {
      throw new Error("SUB2API 回调地址必须是 /auth/callback。");
    }

    const code = String(parsed.searchParams.get("code") || "").trim();
    const state = String(parsed.searchParams.get("state") || "").trim();
    if (!code || !state) {
      throw new Error("回调 URL 中缺少 code 或 state。");
    }

    return {
      url: parsed.toString(),
      code,
      state,
      redirectUri: `${parsed.origin}${parsed.pathname}`,
    };
  }

  function gmRequest(details) {
    return new Promise((resolve, reject) => {
      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        sendRuntimeMessage({ type: "KYLAUTO_HTTP_REQUEST", details })
          .then(resolve)
          .catch(reject);
        return;
      }

      if (typeof GM_xmlhttpRequest !== "function") {
        reject(new Error("当前脚本管理器不支持 GM_xmlhttpRequest，无法跨域调用 SUB2API。"));
        return;
      }

      GM_xmlhttpRequest({
        ...details,
        timeout: details.timeout || 120000,
        onload: resolve,
        ontimeout: () => reject(new Error("SUB2API 请求超时。")),
        onerror: (error) => reject(new Error(error?.error || "SUB2API 网络请求失败。")),
      });
    });
  }

  async function requestSub2Api(settings, path, options = {}) {
    const apiKey = String(settings.sub2apiApiKey || "").trim();
    if (!apiKey) {
      throw new Error("请先填写 SUB2API API Key。");
    }

    const url = buildSub2ApiApiUrl(settings, path);
    const body = options.body === undefined ? undefined : JSON.stringify(options.body);
    const baseHeaders = {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };

    async function send(headers) {
      const response = await gmRequest({
        method: options.method || "GET",
        url,
        headers,
        data: body,
      });

      let payload = null;
      const responseText = String(response.responseText || "");
      try {
        payload = responseText ? JSON.parse(responseText) : null;
      } catch {
        payload = null;
      }

      const responseCode = Number(payload?.code);
      const responseMessage = String(payload?.message || payload?.detail || "").trim();
      const errorText = responseMessage || `${response.status} ${response.statusText || ""}`.trim();
      const authError = response.status === 401
        || response.status === 403
        || /authorization required|unauthorized|forbidden|invalid admin api key|invalid api key|invalid token|invalid bearer token|authentication/i.test(responseMessage);

      if (response.status < 200 || response.status >= 300) {
        const error = new Error(`SUB2API 请求失败：${errorText}`);
        error.isAuthError = authError;
        throw error;
      }

      if (Number.isFinite(responseCode) && responseCode !== 0) {
        const error = new Error(`SUB2API 请求失败：${responseMessage || `code ${responseCode}`}`);
        error.isAuthError = authError;
        throw error;
      }

      if (payload && typeof payload === "object" && Object.prototype.hasOwnProperty.call(payload, "data")) {
        return payload.data;
      }
      return payload;
    }

    if (/^Bearer\s+/i.test(apiKey)) {
      return send({ ...baseHeaders, Authorization: apiKey });
    }

    try {
      return await send({ ...baseHeaders, "x-api-key": apiKey });
    } catch (error) {
      if (!error.isAuthError) throw error;
      return send({ ...baseHeaders, Authorization: `Bearer ${apiKey}` });
    }
  }

  async function fetchSub2ApiGroups(settings) {
    const path = `admin/groups?page=1&page_size=100&status=&sort_by=sort_order&sort_order=asc&timezone=${encodeURIComponent(DISPLAY_TIMEZONE)}`;
    const data = await requestSub2Api(settings, path, { method: "GET" });
    const items = Array.isArray(data?.items)
      ? data.items
      : (Array.isArray(data) ? data : []);
    return items.filter((group) => String(group?.platform || "").toLowerCase() === "openai");
  }

  async function generateAuthUrl(step = 8) {
    const settings = await getSettings();
    await setStepStatus(step, "正在请求 SUB2API 生成 OAuth 授权链接。");
    const data = await requestSub2Api(settings, "admin/openai/generate-auth-url", {
      method: "POST",
      body: {},
    });
    const oauthUrl = String(data?.auth_url || "").trim();
    const sessionId = String(data?.session_id || "").trim();
    const oauthState = String(data?.state || extractOAuthState(oauthUrl)).trim();

    if (!oauthUrl || !sessionId) {
      throw new Error("SUB2API 未返回完整 auth_url / session_id。");
    }

    await setValue(STORE.oauthUrl, oauthUrl);
    await setValue(STORE.sessionId, sessionId);
    await setValue(STORE.oauthState, oauthState);
    await deleteValue(STORE.callbackUrl);
    await deleteValue(STORE.createdAccountId);
    await logStep(step, `OAuth 授权链接已生成，session_id=${sessionId.slice(0, 10)}...`, "ok");
    return { oauthUrl, sessionId, oauthState };
  }

  async function createSub2ApiAccount(callbackUrl) {
    const settings = await getSettings();
    const sessionId = await getValue(STORE.sessionId, "");
    const expectedState = await getValue(STORE.oauthState, "");
    const selectedEmail = await getValue(STORE.selectedAccountEmail, "");

    if (!sessionId) {
      throw new Error("缺少 SUB2API session_id，请重新开始流程。");
    }
    if (!selectedEmail) {
      throw new Error("缺少第六步记录的 Kyl 账号邮箱，停止创建 SUB2API 账号。");
    }

    const callback = parseLocalhostCallback(callbackUrl);
    if (expectedState && expectedState !== callback.state) {
      throw new Error("回调 state 与生成授权链接时的 state 不一致，请重新开始流程。");
    }

    await setStepStatus(FLOW_STEP.finalCallback, "正在通过 SUB2API exchange-code 换取 OAuth credentials。");
    const credentials = await requestSub2Api(settings, "admin/openai/exchange-code", {
      method: "POST",
      body: {
        session_id: String(sessionId || "").trim(),
        code: callback.code,
        state: callback.state,
      },
    });

    await setStepStatus(FLOW_STEP.createAccount, "正在创建 SUB2API OpenAI OAuth 账号。");
    const accountCredentials = {
      ...(credentials || {}),
      model_mapping: buildModelMapping(settings),
    };
    const created = await requestSub2Api(settings, "admin/accounts", {
      method: "POST",
      body: {
        name: selectedEmail,
        notes: "",
        platform: "openai",
        type: "oauth",
        credentials: accountCredentials,
        extra: { email: String(selectedEmail).trim() },
        concurrency: normalizeConcurrency(settings.concurrency),
        priority: normalizePriority(settings.priority),
        group_ids: parseGroupIds(settings.groupIds),
      },
    });

    const accountId = Number(
      created?.id
      || created?.account_id
      || created?.accountId
      || created?.account?.id
      || 0
    );
    const savedAccountId = accountId || "unknown";
    await setValue(STORE.callbackUrl, callback.url);
    await setValue(STORE.createdAccountId, savedAccountId);
    await logStep(FLOW_STEP.createAccount, `账号创建完成：#${accountId || "unknown"}。`, "ok");
    return { accountId: savedAccountId, created };
  }

  async function setStatus(message, options = {}) {
    document.getElementById("kyl-auto-status")?.remove();
    console.log("[KylAuto]", message);
    if (options.log) {
      await addLog(message, options.level || "info");
    }
  }

  async function isFlowActive() {
    const enabled = await getValue(STORE.enabled, false);
    const flowStartedAt = await getValue(STORE.flowStartedAt, 0);
    return Boolean(enabled && flowStartedAt);
  }
  function readOfferEmailFromButton(button) {
    const testId = button.getAttribute("data-testid") || "";
    const fromTestId = testId.replace(/^offer-login-/, "").trim();
    if (EMAIL_PATTERN.test(fromTestId)) return extractEmail(fromTestId);

    const item = button.closest(".v-list-item, [role='listitem']") || button.parentElement;
    return extractEmail(textOf(item?.querySelector(".v-list-item-title")) || textOf(item));
  }

  async function chooseOfferEntry() {
    await setStepStatus(FLOW_STEP.invite, "正在等待 Kyl Invite 页面加载。");
    let offerButtons = [...document.querySelectorAll("button[data-testid^='offer-login-']")]
      .filter(isVisibleElement);

    if (!offerButtons.length) {
      const claimButton = await waitForInviteElement(() => {
        return document.querySelector("[data-testid='claim-offer-button']")
          || findByText("button", "前往领取优惠")
          || document.querySelector(".claim-offer-btn");
      }, "领取优惠按钮");
      await setStepStatus(FLOW_STEP.invite, "已找到“前往领取优惠”，正在点击。");
      clickElement(claimButton);

      offerButtons = await waitForInviteElement(() => {
        const buttons = [...document.querySelectorAll("button[data-testid^='offer-login-']")]
          .filter(isVisibleElement);
        return buttons.length ? buttons : null;
      }, "入口列表");
    }

    const settings = await getSettings();
    const targetDomain = normalizeOfferDomain(settings.offerDomain);
    const offers = offerButtons
      .map((button) => {
        const email = readOfferEmailFromButton(button);
        return {
          button,
          email,
          domain: getEmailDomain(email),
        };
      })
      .filter((item) => item.email && item.domain);

    if (!offers.length) {
      throw new Error("Could not read offer email/domain from the entry list.");
    }

    const selectedOffer = targetDomain
      ? offers.find((item) => item.domain === targetDomain)
      : randomItem(offers);

    if (!selectedOffer) {
      const availableDomains = [...new Set(offers.map((item) => `@${item.domain}`))].join("、");
      await setStepStatus(FLOW_STEP.offerEntry, `未找到指定入口后缀 @${targetDomain} 的“使用此入口”。当前可选：${availableDomains || "无"}`, "error");
      throw new Error(`Offer entry domain not found: @${targetDomain}`);
    }

    const selectedButton = selectedOffer.button;
    const selectedEmail = readOfferEmailFromButton(selectedButton);
    const selectedDomain = getEmailDomain(selectedEmail);

    if (!selectedEmail || !selectedDomain) {
      throw new Error("Could not read the selected offer email/domain.");
    }

    await deleteValue(STORE.selectedEmail);
    await setValue(STORE.selectedDomain, selectedDomain);
    await setValue(STORE.offerEntryClicked, true);
    const sourceText = targetDomain
      ? `已按指定入口后缀 @${selectedDomain} 选择入口`
      : `未指定入口后缀，已从随机入口读取目标后缀 @${selectedDomain}`;
    await setStepStatus(FLOW_STEP.offerEntry, `${sourceText}，正在点击“使用此入口”。`, "ok");
    clickElement(selectedButton);
    return selectedDomain;
  }

  async function handleInvitePage() {
    const storedDomain = await getValue(STORE.selectedDomain, "");
    const kylLoginDone = await getValue(STORE.kylLoginDone, false);
    const sub2apiOAuthStarted = await getValue(STORE.sub2apiOAuthStarted, false);

    const hasAccountList = () => getAccountItems().length > 0;
    const isAuthorizePage = location.pathname.includes("/oauth/authorize");
    if (storedDomain && (isAuthorizePage || hasAccountList())) {
      await handleKylAccountList(storedDomain, sub2apiOAuthStarted);
      return;
    }

    if (kylLoginDone && !sub2apiOAuthStarted) {
      await startSub2ApiOAuthAfterKylLogin();
      return;
    }

    if (!storedDomain) {
      await chooseOfferEntry();
      return;
    }

    if (!kylLoginDone) {
      await setStepStatus(FLOW_STEP.provider, "已点击 Kyl 入口，正在等待 Kyl provider 页面或 Kyl 授权账号列表。");
      await waitForKylAccountListOrProvider(FLOW_STEP.provider, { stopOnKylLogin: true });
      return;
    }

    if (sub2apiOAuthStarted) {
      await waitForKylAccountListOrProvider(FLOW_STEP.sub2apiOAuth, { stopOnKylLogin: false });
      return;
    }

    await setStepStatus(FLOW_STEP.sub2apiOAuth, "Kyl 登录和 SUB2API OAuth 状态已准备完成。", "ok");
  }

  async function handleKylAccountList(storedDomain, sub2apiOAuthStarted = false) {
    if (!storedDomain) {
      await setStepStatus(FLOW_STEP.accountList, "账号列表已出现，但没有记录入口后缀，请重新开始。", "error");
      return false;
    }

    if (sub2apiOAuthStarted) {
      const selectedAccountEmail = await getSelectedOAuthEmail();
      if (!selectedAccountEmail) {
        await setStepStatus(FLOW_STEP.sub2apiOAuth, "SUB2API OAuth 已进入 Kyl 授权页，但没有前面记录的选中账号。", "error");
        return false;
      }
      const selectedAccountDomain = getEmailDomain(selectedAccountEmail);
      if (!selectedAccountDomain) {
        await setStepStatus(FLOW_STEP.sub2apiOAuth, `第六步记录的账号邮箱无效：${selectedAccountEmail}`, "error");
        return false;
      }
      if (storedDomain && selectedAccountDomain !== storedDomain) {
        await setStepStatus(
          FLOW_STEP.sub2apiOAuth,
          `第六步账号后缀 @${selectedAccountDomain} 与入口后缀 @${storedDomain} 不一致，停止点击账号。`,
          "error"
        );
        return false;
      }
      await setStepStatus(FLOW_STEP.sub2apiOAuth, `SUB2API OAuth 已进入 Kyl 授权页，只复用第六步账号：${selectedAccountEmail}`);
      await selectMatchingAccountAndLogin(selectedAccountDomain, {
        requireUnused: false,
        step: FLOW_STEP.sub2apiOAuth,
        preferredEmail: selectedAccountEmail,
        preserveSelectedAccount: true,
      });
      return true;
    }

    const selectedAccountEmail = await getSelectedOAuthEmail();
    if (selectedAccountEmail) {
      const selectedAccountDomain = getEmailDomain(selectedAccountEmail);
      if (!selectedAccountDomain || selectedAccountDomain !== storedDomain) {
        await setStepStatus(
          FLOW_STEP.accountList,
          `本轮已记录账号 ${selectedAccountEmail}，但后缀与入口 @${storedDomain} 不一致，停止重新选择。`,
          "error"
        );
        return false;
      }
      await setStepStatus(FLOW_STEP.accountList, `本轮已记录账号，只复用这一个：${selectedAccountEmail}`);
      await selectMatchingAccountAndLogin(storedDomain, {
        requireUnused: false,
        step: FLOW_STEP.accountPick,
        preferredEmail: selectedAccountEmail,
        preserveSelectedAccount: true,
      });
      return true;
    }

    await setStepStatus(FLOW_STEP.accountList, "已进入 Kyl 授权账号页，准备选择尚未使用且后缀一致的账号。");
    await selectMatchingAccountAndLogin(storedDomain, { requireUnused: true, step: FLOW_STEP.accountPick });
    return true;
  }

  async function handleKylAccountListIfPresent() {
    const accountItems = getAccountItems();
    if (!accountItems.length) return false;
    const storedDomain = await getValue(STORE.selectedDomain, "");
    const sub2apiOAuthStarted = await getValue(STORE.sub2apiOAuthStarted, false);
    await logStep(
      sub2apiOAuthStarted ? FLOW_STEP.sub2apiOAuth : FLOW_STEP.accountList,
      `检测到 Kyl 账号列表：${accountItems.length} 个账号项。`,
      "info"
    );
    return handleKylAccountList(storedDomain, sub2apiOAuthStarted);
  }

  function getAccountListDiagnostics() {
    const accountTestIds = document.querySelectorAll(".v-list-item[data-testid^='account-'], [role='listitem'][data-testid^='account-']").length;
    const loginButtons = document.querySelectorAll("button[data-testid^='account-login-'], .account-login-btn").length;
    const emailTitles = [...document.querySelectorAll(".v-list-item-title")]
      .filter((title) => EMAIL_PATTERN.test(textOf(title))).length;
    const iframes = document.querySelectorAll("iframe").length;
    return { accountTestIds, loginButtons, emailTitles, iframes };
  }

  async function waitForKylAccountListOrProvider(step = FLOW_STEP.provider, options = {}) {
    const { stopOnKylLogin = true } = options;
    const startedAt = Date.now();
    let lastLogAt = 0;

    while (Date.now() - startedAt < INVITE_WAIT_TIMEOUT_MS) {
      if (!await getValue(STORE.enabled, false)) return false;
      if (stopOnKylLogin
        && (await getValue(STORE.kylLoginSubmitted, false) || await getValue(STORE.kylLoginDone, false))) {
        return false;
      }

      if (await handleKylAccountListIfPresent()) return true;

      const providerLink = findProviderLink();
      if (providerLink) {
        await clickProviderLink(step, "已找到 Kyl provider，正在点击进入账号列表。");
        return true;
      }

      const now = Date.now();
      if (now - lastLogAt > 5000) {
        lastLogAt = now;
        const seconds = Math.round((now - startedAt) / 1000);
        const diag = getAccountListDiagnostics();
        await logStep(
          step,
          `仍在等待 Kyl 账号列表，已等待 ${seconds}s。候选：账号项 ${diag.accountTestIds}，登录按钮 ${diag.loginButtons}，邮箱标题 ${diag.emailTitles}，iframe ${diag.iframes}。`,
          "info"
        );
      }

      await sleep(500);
    }

    await setStepStatus(step, "等待 Kyl provider/账号列表超时。请确认账号列表是否在当前页面或 iframe 中。", "warn");
    return false;
  }

  function findProviderLink() {
    const links = [...document.querySelectorAll("a[href], a.provider-link")];
    return links.find((link) => {
      const href = link.href || "";
      return href.includes("invite.kyl23333.xyz/oauth/authorize");
    }) || links.find((link) => {
      const href = link.href || "";
      const imgAlt = link.querySelector("img")?.getAttribute("alt") || "";
      return (isVisibleElement(link) || href)
        && link.classList.contains("provider-link")
        && /kyl/i.test(imgAlt);
    }) || null;
  }

  function isKylAuthorizePage() {
    return location.hostname === "invite.kyl23333.xyz"
      && location.pathname.includes("/oauth/authorize");
  }

  function isLikelyLoginFailurePage() {
    const text = textOf(document.body || document.documentElement);
    return /登录失败|授权失败|认证失败|失败|错误|error|invalid|unauthorized|forbidden/i.test(text)
      && !/尚未使用|最近登录/.test(text);
  }

  function inspectKylLoginState() {
    const providerLink = findProviderLink();
    const accountItems = getAccountItems();
    const callbackUrl = isLocalhostOAuthCallbackUrl(location.href);
    let state = "unknown";

    if (callbackUrl) state = "localhost_callback";
    else if (providerLink) state = "provider_page";
    else if (location.hostname === "oauth.kyl23333.xyz") state = "kyl_callback";
    else if (isKylAuthorizePage() || accountItems.length) state = "kyl_account_page";
    else if (isLikelyLoginFailurePage()) state = "login_error_page";
    else if (location.hostname === "oauth.luminet.cn") state = "provider_host";

    return {
      state,
      url: location.href,
      providerLink: Boolean(providerLink),
      accountItems: accountItems.length,
      callbackUrl,
    };
  }

  function inspectChatGptPostLoginState() {
    if (location.hostname !== "chatgpt.com" && location.hostname !== "www.chatgpt.com") {
      return { success: false, state: "not_chatgpt", url: location.href };
    }

    if (/^\/auth(?:\/|$)/i.test(location.pathname) || /\/login(?:\/|$)/i.test(location.pathname)) {
      return { success: false, state: "chatgpt_auth_page", url: location.href };
    }

    const pageText = textOf(document.body || document.documentElement);
    const onboardingTitlePattern = /what\s+brings\s+you\s+to\s+chatgpt|what\s+brings\s+you\s+here|what\s+will\s+you\s+use\s+chatgpt\s+for|how\s+do\s+you\s+plan\s+to\s+use\s+chatgpt|what\s+do\s+you\s+(?:mainly\s+)?want\s+to\s+use\s+chatgpt\s+for|we[’']ll\s+use\s+this\s+information/i;
    const onboardingOptionPattern = /school\s+work\s+personal\s+tasks\s+fun\s+and\s+entertainment|personal\s+tasks|fun\s+and\s+entertainment|personal\s+use|work\s+or\s+business|education/i;
    const onboardingChinesePattern = /是什么促使你使用\s*ChatGPT|你(?:主要)?想用\s*ChatGPT\s*做什么|你打算如何使用\s*ChatGPT|使用\s*ChatGPT\s*的(?:主要)?目的|我们会利用这些信息|我们将使用这些信息|学校\s+工作\s+个人任务\s+乐趣和娱乐|个人任务\s+乐趣和娱乐/i;
    const isOnboarding = onboardingTitlePattern.test(pageText)
      || onboardingOptionPattern.test(pageText)
      || onboardingChinesePattern.test(pageText);
    const isHome = /where\s+should\s+we\s+begin|您想从哪里开始|从哪里开始/i.test(pageText)
      || Boolean(document.querySelector("textarea, [contenteditable='true']"));

    if (isOnboarding) return { success: true, state: "onboarding", url: location.href };
    if (isHome) return { success: true, state: "home", url: location.href };
    return { success: true, state: "chatgpt", url: location.href };
  }

  async function maybeMarkKylLoginDone() {
    const submitted = await getValue(STORE.kylLoginSubmitted, false);
    const done = await getValue(STORE.kylLoginDone, false);
    if (done) return false;
    if (!submitted) return false;

    const postLogin = inspectChatGptPostLoginState();
    if (!postLogin.success) return false;

    await setValue(STORE.kylLoginDone, true);
    await setStepStatus(FLOW_STEP.kylDone, `检测到 ChatGPT 登录后页面状态：${postLogin.state}，判定 Kyl 登录成功。`, "ok");
    return true;
  }

  function isOpenAiAuthPage() {
    if (!OPENAI_AUTH_HOSTS.has(location.hostname)) return false;
    if (location.hostname === "chatgpt.com" || location.hostname === "www.chatgpt.com") {
      return true;
    }
    return true;
  }

  function getInputLabelText(input) {
    const labels = [];
    const id = input.getAttribute("id");
    if (id) {
      const escaped = window.CSS?.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
      document.querySelectorAll(`label[for="${escaped}"]`).forEach((label) => labels.push(textOf(label)));
    }
    const wrapperLabel = input.closest("label");
    if (wrapperLabel) labels.push(textOf(wrapperLabel));
    return labels.join(" ");
  }

  function scoreEmailInput(input) {
    if (!input || !isVisibleElement(input) || input.disabled || input.readOnly) return -1;
    const type = String(input.getAttribute("type") || input.type || "text").toLowerCase();
    if (/^(password|tel|phone|checkbox|radio|hidden|button|submit|reset|file|date|number)$/i.test(type)) return -1;

    const name = String(input.getAttribute("name") || "").toLowerCase();
    const id = String(input.getAttribute("id") || "").toLowerCase();
    const autocomplete = String(input.getAttribute("autocomplete") || "").toLowerCase();
    const inputMode = String(input.getAttribute("inputmode") || "").toLowerCase();
    const placeholder = String(input.getAttribute("placeholder") || "").toLowerCase();
    const ariaLabel = String(input.getAttribute("aria-label") || "").toLowerCase();
    const labelText = getInputLabelText(input).toLowerCase();
    const nearbyText = textOf(input.closest("form, [role='dialog'], main, section") || input.parentElement).toLowerCase();
    const identityText = [type, name, id, autocomplete, inputMode, placeholder, ariaLabel, labelText].join(" ");

    if (/\b(code|otp|passcode|verification)\b|验证码|代码/.test(identityText)) return -1;
    if (/(phone|tel|mobile|手机号|手机|电话|name|first|last|birthday|age|搜索|search)/i.test(identityText)
      && !/(e-?mail|邮箱|电子邮件|username|loginfmt)/i.test(identityText)) {
      return -1;
    }

    let score = 0;
    if (type === "email") score += 70;
    if (inputMode === "email") score += 35;
    if (autocomplete === "email" || autocomplete === "username") score += 40;
    if (/loginfmt/.test(name)) score += 60;
    if (/^(email|username)$/.test(name)) score += 45;
    if (/(email|username|loginfmt)/.test(name)) score += 35;
    if (/(email|username|loginfmt)/.test(id)) score += 30;
    if (/(e-?mail|email address|邮箱|电子邮件|username)/i.test(placeholder)) score += 40;
    if (/(e-?mail|email address|邮箱|电子邮件|username)/i.test(ariaLabel)) score += 35;
    if (/(e-?mail|email address|邮箱|电子邮件|username)/i.test(labelText)) score += 35;
    if (/(log\s*in|sign\s*in|continue|登录|登入|继续|下一步)/i.test(nearbyText)) score += 15;
    if (input.value && EMAIL_PATTERN.test(input.value)) score += 10;
    return score;
  }

  function findEmailInput() {
    const inputs = [...document.querySelectorAll("input, textarea")];
    const scored = inputs
      .map((input, index) => ({ input, index, score: scoreEmailInput(input) }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score || a.index - b.index);
    return scored[0]?.input || null;
  }

  function findContinueButtonForInput(input) {
    const form = input?.closest("form");
    const scoped = form ? findActionByPattern(CONTINUE_PATTERN, form) : null;
    if (scoped) return scoped;

    const submit = form?.querySelector("button[type='submit'], input[type='submit']");
    if (submit && isVisibleElement(submit) && isActionEnabled(submit)) return submit;

    return findActionByPattern(CONTINUE_PATTERN)
      || [...document.querySelectorAll("button[type='submit'], input[type='submit']")]
        .find((el) => isVisibleElement(el) && isActionEnabled(el))
      || null;
  }

  function findAnotherAccountButton() {
    return findActionByPattern(ANOTHER_ACCOUNT_PATTERN);
  }

  function isSigninConsentPage() {
    return location.hostname === "external.auth.openai.com"
      && /\/sso\/signin-consent/i.test(location.pathname);
  }

  function isChatGptOAuthConsentPage() {
    return location.hostname === "auth.openai.com"
      && /\/sign-in-with-chatgpt\/[^/]+\/consent/i.test(location.pathname);
  }

  function findChatGptOAuthConsentButton() {
    const root = document.querySelector("form, main, [role='main'], body") || document;
    const candidates = [...root.querySelectorAll("button, input[type='submit'], [role='button'], a[href]")]
      .filter((el) => isVisibleElement(el) && isActionEnabled(el))
      .filter((el) => !/取消|cancel/i.test(getActionText(el)));

    return candidates.find((el) => /continue/i.test(String(el.getAttribute("data-dd-action-name") || "")))
      || candidates.find((el) => el.matches("button[type='submit'], input[type='submit']"))
      || candidates.find((el) => CHATGPT_CONSENT_PATTERN.test(getActionText(el)))
      || null;
  }

  function findSigninConsentButton() {
    const scopedRoot = document.querySelector("form, main, [role='main'], body") || document;
    return [...scopedRoot.querySelectorAll("button, input[type='submit'], [role='button']")]
      .filter((el) => isVisibleElement(el) && isActionEnabled(el))
      .find((el) => {
        const text = getActionText(el);
        return SIGNIN_CONSENT_PATTERN.test(text)
          || (el.matches("button[type='submit'], input[type='submit']") && /signin-consent/i.test(location.pathname));
      })
      || null;
  }

  async function handleSigninConsentPage() {
    const button = await waitFor(() => findSigninConsentButton(), 60000);
    await setStepStatus(FLOW_STEP.kylDone, "检测到 OpenAI SSO 批准登录页，正在点击“批准登录”。");
    clickElement(button);
    await waitFor(() => {
      return location.hostname !== "external.auth.openai.com"
        || !/\/sso\/signin-consent/i.test(location.pathname)
        || isLocalhostOAuthCallbackUrl(location.href);
    }, 60000).catch(() => null);
  }

  async function handleChatGptOAuthConsentPage(step = FLOW_STEP.sub2apiOAuth) {
    const button = await waitFor(() => findChatGptOAuthConsentButton(), 60000);
    await setStepStatus(step, "检测到 ChatGPT OAuth 授权确认页，正在点击“继续”。");
    clickElement(button);
    await waitFor(() => {
      return isLocalhostOAuthCallbackUrl(location.href)
        || location.hostname !== "auth.openai.com"
        || !/\/sign-in-with-chatgpt\/[^/]+\/consent/i.test(location.pathname);
    }, 60000).catch(() => null);
  }

  async function clickProviderLink(step = 3, message = "已进入 Kyl provider 页面，正在点击 Kyl provider。") {
    const providerLink = await waitFor(() => findProviderLink(), 60000);
    await setStepStatus(step, message);
    if (isVisibleElement(providerLink)) {
      clickElement(providerLink);
    } else if (providerLink.href) {
      location.assign(providerLink.href);
    } else {
      clickElement(providerLink);
    }
    await waitForKylAccountListAfterProvider(step, { stopOnKylLogin: step !== FLOW_STEP.sub2apiOAuth });
    await handleKylAccountListIfPresent();
  }

  async function waitForKylAccountListAfterProvider(step, options = {}) {
    const { stopOnKylLogin = true } = options;
    const startedAt = Date.now();
    let lastLogAt = 0;
    await setStepStatus(step, "已点击 Kyl provider，正在循环等待 Kyl 账号列表出现。");

    while (Date.now() - startedAt < INVITE_WAIT_TIMEOUT_MS) {
      if (stopOnKylLogin
        && (await getValue(STORE.kylLoginSubmitted, false) || await getValue(STORE.kylLoginDone, false))) {
        return false;
      }

      const accountItems = getAccountItems();
      if (accountItems.length) {
        await logStep(step, `Kyl 账号列表已出现：${accountItems.length} 个账号项。`, "ok");
        return accountItems;
      }

      if (isLocalhostOAuthCallbackUrl(location.href)) return true;

      const now = Date.now();
      if (now - lastLogAt > 5000) {
        lastLogAt = now;
        const seconds = Math.round((now - startedAt) / 1000);
        await logStep(step, `仍在等待 Kyl 账号列表，已等待 ${seconds}s。网络慢或页面异步加载时这是正常现象。`, "info");
      }
      await sleep(500);
    }

    await setStepStatus(step, "等待 Kyl 账号列表超时。若页面已显示账号列表，请刷新当前页或重新开始。", "warn");
    return null;
  }

  async function handlePreKylProviderPage() {
    if (await handleKylAccountListIfPresent()) return;
    await setStepStatus(FLOW_STEP.provider, "正在等待 Kyl provider 链接。");
    await waitForKylAccountListOrProvider(FLOW_STEP.provider, { stopOnKylLogin: true });
  }

  async function submitSub2ApiOAuthEmail(selectedEmail) {
    if (isChatGptOAuthConsentPage()) {
      await handleChatGptOAuthConsentPage(FLOW_STEP.sub2apiOAuth);
      return;
    }

    await setStepStatus(FLOW_STEP.sub2apiOAuth, "正在等待 SUB2API OAuth 登录页出现邮箱输入框或 Kyl provider。");
    const firstTarget = await waitFor(() => {
      if (isChatGptOAuthConsentPage()) return findChatGptOAuthConsentButton();
      return findProviderLink()
        || findEmailInput()
        || findAnotherAccountButton()
        || null;
    }, 45000);

    if (firstTarget.tagName === "A" && findProviderLink() === firstTarget) {
      await clickProviderLink(FLOW_STEP.sub2apiOAuth, "当前已在 Kyl provider 页面，正在点击 provider。");
      await handleKylAccountListIfPresent();
      return;
    }

    if (ANOTHER_ACCOUNT_PATTERN.test(getActionText(firstTarget))) {
      await setStepStatus(FLOW_STEP.sub2apiOAuth, "检测到已登录账号选择页，正在切换到其他账号。", "warn");
      clickElement(firstTarget);
      await sleep(800);
    }

    if (isChatGptOAuthConsentPage()) {
      await handleChatGptOAuthConsentPage(FLOW_STEP.sub2apiOAuth);
      return;
    }

    const emailInput = await waitFor(() => findProviderLink() || findEmailInput(), 30000);
    if (emailInput.tagName === "A" && findProviderLink() === emailInput) {
      await clickProviderLink(FLOW_STEP.sub2apiOAuth, "正在点击 Kyl provider。");
      await handleKylAccountListIfPresent();
      return;
    }

    const current = String(emailInput.value || "").trim();
    if (current.toLowerCase() !== selectedEmail.toLowerCase()) {
      await setStepStatus(FLOW_STEP.sub2apiOAuth, `正在填写 SUB2API OAuth 邮箱：${selectedEmail}`);
      fillInput(emailInput, selectedEmail);
      await sleep(300);
    }

    const continueButton = await waitFor(() => findContinueButtonForInput(emailInput), 15000);
    await setStepStatus(FLOW_STEP.sub2apiOAuth, "正在提交 SUB2API OAuth 邮箱。");
    clickElement(continueButton);

    await clickProviderLink(FLOW_STEP.sub2apiOAuth, "已进入 Kyl provider 页面，正在点击 provider。");
    await handleKylAccountListIfPresent();
  }

  async function handleOpenAiAuthPage() {
    if (isChatGptOAuthConsentPage()) {
      await handleChatGptOAuthConsentPage(FLOW_STEP.sub2apiOAuth);
      return;
    }

    if (isSigninConsentPage()) {
      await handleSigninConsentPage();
      return;
    }

    const sub2apiOAuthStarted = await getValue(STORE.sub2apiOAuthStarted, false);
    const kylLoginDone = await getValue(STORE.kylLoginDone, false);
    if (!sub2apiOAuthStarted && await maybeMarkKylLoginDone()) {
      await startSub2ApiOAuthAfterKylLogin();
      return;
    }

    if (!sub2apiOAuthStarted && kylLoginDone) {
      await startSub2ApiOAuthAfterKylLogin();
      return;
    }

    const submitted = await getValue(STORE.kylLoginSubmitted, false);
    if (submitted && !sub2apiOAuthStarted) {
      await setStepStatus(FLOW_STEP.kylDone, "Kyl 账号登录已提交，正在等待进入 ChatGPT 登录后页面。");
      return;
    }

    const selectedEmail = await getSelectedOAuthEmail();
    const selectedDomain = await getValue(STORE.selectedDomain, "");
    if (!selectedEmail) {
      await setStepStatus(
        FLOW_STEP.provider,
        selectedDomain
          ? `已记录目标后缀 @${selectedDomain}，但还没有选中尚未使用账号，继续等待 Kyl 授权账号列表。`
          : "没有找到目标后缀，请从面板重新开始。",
        selectedDomain ? "warn" : "error"
      );
      return;
    }

    if (sub2apiOAuthStarted) {
      await submitSub2ApiOAuthEmail(selectedEmail);
    } else {
      await handlePreKylProviderPage();
    }
  }

  async function handleProviderPage() {
    if (await handleKylAccountListIfPresent()) return;
    const sub2apiOAuthStarted = await getValue(STORE.sub2apiOAuthStarted, false);
    if (!sub2apiOAuthStarted && await maybeMarkKylLoginDone()) {
      await startSub2ApiOAuthAfterKylLogin();
      return;
    }

    if (sub2apiOAuthStarted) {
      const selectedEmail = await getSelectedOAuthEmail();
      if (!selectedEmail) {
        await setStepStatus(FLOW_STEP.sub2apiOAuth, "SUB2API OAuth 已启动，但还没有记录 Kyl 登录账号邮箱。", "error");
        return;
      }
      await submitSub2ApiOAuthEmail(selectedEmail);
    } else {
      await handlePreKylProviderPage();
    }
  }

  async function handleKylOAuthCallbackPage() {
    const sub2apiOAuthStarted = await getValue(STORE.sub2apiOAuthStarted, false);
    if (await handleKylAccountListIfPresent()) return;
    if (findProviderLink()) {
      await clickProviderLink(
        sub2apiOAuthStarted ? FLOW_STEP.sub2apiOAuth : FLOW_STEP.provider,
        "已进入 Kyl provider 中转页，正在点击 provider 进入账号列表。"
      );
      return;
    }

    if (!sub2apiOAuthStarted) {
      const waited = await waitForKylAccountListOrProvider(FLOW_STEP.provider, { stopOnKylLogin: true });
      if (waited) return;
    }

    if (!sub2apiOAuthStarted) {
      const submitted = await getValue(STORE.kylLoginSubmitted, false);
      if (!submitted) {
        await setStepStatus(FLOW_STEP.provider, "已进入 Kyl OAuth 页面，但未发现 provider 链接，也没有账号登录提交记录，继续等待。", "warn");
        return;
      }
      await setStepStatus(FLOW_STEP.kylDone, "已进入 Kyl OAuth callback，继续等待跳转到 ChatGPT 登录后页面。");
      return;
    }

    const waited = await waitForKylAccountListOrProvider(FLOW_STEP.sub2apiOAuth, { stopOnKylLogin: false });
    if (waited) return;
    await setStepStatus(FLOW_STEP.sub2apiOAuth, "已进入 Kyl OAuth callback，等待继续跳转到最终 OAuth callback。");
  }

  function getAccountItems() {
    const found = new Set();
    document
      .querySelectorAll(".account-list .v-list-item, .v-list-item[data-testid^='account-'], [role='listitem'][data-testid^='account-']")
      .forEach((item) => {
        if (!item.matches("button") && (isVisibleElement(item) || EMAIL_PATTERN.test(textOf(item)))) found.add(item);
      });
    document.querySelectorAll("button[data-testid^='account-login-'], .account-login-btn").forEach((button) => {
      const item = button.closest(".v-list-item, [role='listitem']");
      if (item && (isVisibleElement(item) || EMAIL_PATTERN.test(textOf(item)))) found.add(item);
    });
    document.querySelectorAll(".v-list-item-title").forEach((title) => {
      if (!EMAIL_PATTERN.test(textOf(title))) return;
      const item = title.closest(".v-list-item, [role='listitem']");
      if (item) found.add(item);
    });
    return [...found];
  }

  function getAccountEmail(item) {
    return extractEmail(textOf(item.querySelector(".v-list-item-title")) || textOf(item));
  }

  function isUnusedAccountItem(item) {
    return /尚未使用|未使用|unused|not\s*used/i.test(textOf(item));
  }

  function findLoginButtonForAccountItem(item) {
    return item.querySelector("button[data-testid^='account-login-'], .account-login-btn")
      || [...document.querySelectorAll("button[data-testid^='account-login-'], .account-login-btn")]
        .find((button) => button.closest(".v-list-item, [role='listitem']") === item)
      || null;
  }

  async function selectMatchingAccountAndLogin(selectedDomain, options = {}) {
    const domain = selectedDomain.toLowerCase();
    const {
      requireUnused = true,
      step = 6,
      preferredEmail = "",
      preserveSelectedAccount = false,
    } = options;
    const loginStep = requireUnused ? FLOW_STEP.accountLogin : step;
    const normalizedPreferredEmail = String(preferredEmail || "").trim().toLowerCase();
    const preferredDomain = normalizedPreferredEmail ? getEmailDomain(normalizedPreferredEmail) : "";
    if (normalizedPreferredEmail && preferredDomain !== domain) {
      const message = `指定账号 ${preferredEmail} 的后缀 @${preferredDomain || "unknown"} 与目标后缀 @${domain} 不一致，停止点击账号。`;
      await logStep(step, message, "error");
      throw new Error(message);
    }

    await setStepStatus(
      step,
      normalizedPreferredEmail
        ? `正在等待 Kyl 账号列表，只复用第六步记录账号：${preferredEmail}。`
        : `正在等待 Kyl 账号列表，目标后缀：@${domain}${requireUnused ? "，只选择“尚未使用”" : ""}。`
    );
    const items = await waitFor(() => {
      const found = getAccountItems();
      return found.length ? found : null;
    }, INVITE_WAIT_TIMEOUT_MS);

    const matchingItems = items.filter((item) => {
      const email = getAccountEmail(item).toLowerCase();
      return email.endsWith(`@${domain}`)
        && (!normalizedPreferredEmail || email === normalizedPreferredEmail)
        && (!requireUnused || isUnusedAccountItem(item))
        && findLoginButtonForAccountItem(item);
    });

    if (!matchingItems.length) {
      const message = normalizedPreferredEmail
        ? `账号列表已加载，但没有找到前面记录的账号：${preferredEmail}。`
        : requireUnused
        ? `账号列表已加载，但没有找到“尚未使用”且后缀为 @${domain} 的账号。`
        : `账号列表已加载，但没有找到后缀为 @${domain} 的账号。`;
      await logStep(step, message, "error");
      throw new Error(normalizedPreferredEmail
        ? `Recorded account ${preferredEmail} was not found.`
        : requireUnused
        ? `No unused account email ending with @${domain} was found.`
        : `No account email ending with @${domain} was found.`);
    }

    const selectedItem = normalizedPreferredEmail ? matchingItems[0] : randomItem(matchingItems);
    const accountEmail = getAccountEmail(selectedItem);
    const normalizedAccountEmail = String(accountEmail || "").trim().toLowerCase();
    if (normalizedPreferredEmail && normalizedAccountEmail !== normalizedPreferredEmail) {
      const message = `账号选择校验失败：页面匹配到 ${accountEmail || "unknown"}，但第六步记录的是 ${preferredEmail}。`;
      await logStep(step, message, "error");
      throw new Error(message);
    }
    const loginButton = findLoginButtonForAccountItem(selectedItem);

    await setStepStatus(
      step,
      normalizedPreferredEmail
        ? `已复用第六步记录账号：${accountEmail || preferredEmail}`
        : `已选择并记录尚未使用账号：${accountEmail || `*@${domain}`}`,
      "ok"
    );
    const existingSelectedAccount = String(await getValue(STORE.selectedAccountEmail, "") || "").trim().toLowerCase();
    if (preserveSelectedAccount && existingSelectedAccount && normalizedAccountEmail && existingSelectedAccount !== normalizedAccountEmail) {
      const message = `账号记录不一致：已记录 ${existingSelectedAccount}，本次准备点击 ${normalizedAccountEmail}，停止继续。`;
      await logStep(step, message, "error");
      throw new Error(message);
    }
    if (!preserveSelectedAccount || !existingSelectedAccount) {
      await setValue(STORE.selectedAccountEmail, accountEmail || "");
    }
    clickElement(selectedItem);
    await sleep(250);

    if (!loginButton) {
      throw new Error("Matching account was found, but its login button was not found.");
    }

    await setStepStatus(loginStep, "正在点击 Kyl 账号登录按钮。");
    if (requireUnused) await setValue(STORE.kylLoginSubmitted, true);
    clickElement(loginButton);

    await waitFor(() => {
      return !location.hostname.includes("invite.kyl23333.xyz")
        || !location.pathname.includes("/oauth/authorize")
        || findProviderLink()
        || isLocalhostOAuthCallbackUrl(location.href);
    }, 60000).catch(() => null);

    if (isLocalhostOAuthCallbackUrl(location.href)) {
      await handleCallbackPage();
    }
  }

  async function processCallbackUrl(rawUrl) {
    const callbackUrl = String(rawUrl || "").trim();
    if (!isLocalhostOAuthCallbackUrl(callbackUrl)) {
      throw new Error("Callback URL 必须是 localhost/127.0.0.1 的 /auth/callback，并包含 code 和 state。");
    }

    if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
      await sendRuntimeMessage({ type: "KYLAUTO_PROCESS_CALLBACK", callbackUrl });
      return;
    }

    const createdAccountId = await getValue(STORE.createdAccountId, "");
    const savedCallbackUrl = await getValue(STORE.callbackUrl, "");
    if (createdAccountId && savedCallbackUrl === callbackUrl) {
      await setValue(STORE.enabled, false);
      await deleteValue(STORE.callbackProcessing);
      await setStepStatus(FLOW_STEP.complete, `流程已完成，SUB2API 账号：#${createdAccountId}`, "ok");
      return;
    }

    const processing = await getValue(STORE.callbackProcessing, null);
    if (processing?.url === callbackUrl && Date.now() - Number(processing.ts || 0) < 120000) {
      await setStepStatus(FLOW_STEP.finalCallback, "当前 callback 正在处理中，跳过重复提交。", "warn");
      return;
    }
    const failed = await getValue(STORE.callbackFailed, null);
    if (failed?.url === callbackUrl) {
      await setStepStatus(FLOW_STEP.finalCallback, "当前 callback 已处理失败，跳过重复提交。请重新开始生成新的 OAuth 链接。", "warn");
      return;
    }

    await setStepStatus(FLOW_STEP.finalCallback, "已捕获 localhost OAuth callback。", "ok");
    await setValue(STORE.callbackProcessing, { url: callbackUrl, ts: Date.now() });
    await setValue(STORE.callbackUrl, callbackUrl);
    try {
      const result = await createSub2ApiAccount(callbackUrl);
      await setValue(STORE.enabled, false);
      await deleteValue(STORE.callbackProcessing);
      await setStepStatus(FLOW_STEP.complete, `流程完成，SUB2API 账号：#${result.accountId || "unknown"}`, "ok");
    } catch (error) {
      await deleteValue(STORE.callbackProcessing);
      await setValue(STORE.callbackFailed, { url: callbackUrl, ts: Date.now(), error: error.message || String(error) });
      throw error;
    }
  }

  async function handleCallbackPage() {
    if (!isLocalhostOAuthCallbackUrl(location.href)) return;
    await processCallbackUrl(location.href);
  }

  try {
    const host = location.hostname;
    if (!TARGET_HOSTS.has(host)) return;

    document.getElementById("kyl-auto-status")?.remove();
    const enabled = await isFlowActive();
    if (!enabled) return;

    if (host === "invite.kyl23333.xyz") {
      await handleInvitePage();
    } else if (host === "localhost" || host === "127.0.0.1") {
      await handleCallbackPage();
    } else if (host === "oauth.luminet.cn") {
      await handleProviderPage();
    } else if (host === "oauth.kyl23333.xyz") {
      await handleKylOAuthCallbackPage();
    } else if (isOpenAiAuthPage()) {
      await handleOpenAiAuthPage();
    } else {
      if (await maybeMarkKylLoginDone()) await startSub2ApiOAuthAfterKylLogin();
    }
  } catch (error) {
    console.error("[KylAuto]", error);
    await addLog(`错误：${error.message}`, "error");
    await setStatus(`Stopped: ${error.message}`);
  }
})();
