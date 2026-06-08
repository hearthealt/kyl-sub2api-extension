const START_URL = "https://invite.kyl23333.xyz/";
const DEFAULT_SUB2API_URL = "https://sub2api.kunstone.com";
const DEFAULT_MODELS = "gpt-5.4,gpt-5.5";
const CHATGPT_CLEANUP_ORIGINS = [
  "https://chatgpt.com",
  "https://www.chatgpt.com",
  "https://chat.openai.com",
  "https://auth.openai.com",
  "https://auth0.openai.com",
  "https://accounts.openai.com",
  "https://openai.com",
];
const CHATGPT_CLEANUP_HOSTNAMES = [
  "chatgpt.com",
  "www.chatgpt.com",
  "chat.openai.com",
  "auth.openai.com",
  "auth0.openai.com",
  "accounts.openai.com",
  "openai.com",
];
const CHATGPT_CLEANUP_COOKIE_ROOT_DOMAINS = ["chatgpt.com", "openai.com"];
const CHATGPT_CLEANUP_ORIGIN_TYPES = {
  unprotectedWeb: true,
  protectedWeb: true,
};
const processingCallbackUrls = new Set();
const CALLBACK_PROCESSING_TTL_MS = 10 * 60 * 1000;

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

const PER_RUN_STATE_KEYS = [
  STORE.selectedEmail,
  STORE.selectedDomain,
  STORE.selectedAccountEmail,
  STORE.offerEntryClicked,
  STORE.kylLoginSubmitted,
  STORE.kylLoginDone,
  STORE.sub2apiOAuthStarted,
  STORE.oauthUrl,
  STORE.oauthState,
  STORE.sessionId,
  STORE.callbackUrl,
  STORE.createdAccountId,
  STORE.runStartedAt,
];

const FLOW_STATE_KEYS = [
  STORE.enabled,
  STORE.selectedEmail,
  STORE.selectedDomain,
  STORE.selectedAccountEmail,
  STORE.offerEntryClicked,
  STORE.kylLoginSubmitted,
  STORE.kylLoginDone,
  STORE.sub2apiOAuthStarted,
  STORE.oauthUrl,
  STORE.oauthState,
  STORE.sessionId,
  STORE.callbackUrl,
  STORE.callbackProcessing,
  STORE.callbackFailed,
  STORE.createdAccountId,
  STORE.createdAccounts,
  STORE.runTotal,
  STORE.runCompleted,
  STORE.flowStartedAt,
  STORE.batchStartedAt,
  STORE.batchFinishedAt,
  STORE.runStartedAt,
  STORE.panelOpen,
];

const DEFAULT_SETTINGS = {
  sub2apiUrl: DEFAULT_SUB2API_URL,
  sub2apiApiKey: "",
  offerDomain: "",
  models: DEFAULT_MODELS,
  concurrency: 1,
  priority: 1,
  groupIds: "",
};

function formatTime(ts = Date.now()) {
  const date = new Date(ts);
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatDuration(ms = 0) {
  const totalSeconds = Math.max(0, Math.round(Number(ms) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours) return `${hours}小时${minutes}分${seconds}秒`;
  if (minutes) return `${minutes}分${seconds}秒`;
  return `${seconds}秒`;
}

async function getValue(key, fallback) {
  const result = await chrome.storage.local.get(key);
  return Object.prototype.hasOwnProperty.call(result, key) ? result[key] : fallback;
}

async function setValue(key, value) {
  await chrome.storage.local.set({ [key]: value });
}

async function deleteValue(key) {
  await chrome.storage.local.remove(key);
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

  if (/仍在等待|正在等待|继续等待|等待继续跳转|当前 callback|开始监听/.test(normalized)) {
    return `${step}:${normalized.replace(/已等待 Ns/g, "已等待")}`;
  }
  return "";
}

async function addLog(message, level = "info") {
  const logs = await getValue(STORE.logs, []);
  const normalizedMessage = String(message || "").trim();
  const entry = { ts: Date.now(), time: formatTime(), level, message: normalizedMessage };
  const normalizedLogs = Array.isArray(logs) ? [...logs] : [];
  const dedupeKey = getLogDedupeKey(normalizedMessage, level);
  if (dedupeKey) {
    const existingIndex = normalizedLogs.findLastIndex((item) => item?.dedupeKey === dedupeKey);
    if (existingIndex >= 0) {
      normalizedLogs.splice(existingIndex, 1);
      await setValue(STORE.logs, [...normalizedLogs, { ...entry, dedupeKey }].slice(-160));
      return;
    }
    entry.dedupeKey = dedupeKey;
  }
  const nextLogs = [...normalizedLogs, entry].slice(-160);
  await setValue(STORE.logs, nextLogs);
}

function parseUrlSafely(rawUrl = "") {
  try {
    return new URL(String(rawUrl || ""));
  } catch {
    return null;
  }
}

function summarizeCallbackUrl(callbackUrl = "") {
  const parsed = parseUrlSafely(callbackUrl);
  if (!parsed) return "callback 已捕获";
  const code = parsed.searchParams.get("code") || "";
  const state = parsed.searchParams.get("state") || "";
  return `callback 已捕获：code=${code.slice(0, 12)}...，state=${state.slice(0, 12)}...`;
}

function normalizeRunTotal(value) {
  const numeric = Math.trunc(Number(value));
  if (!Number.isFinite(numeric) || numeric < 1) return 1;
  return Math.min(numeric, 999);
}

function isChatGptCleanupUrl(rawUrl = "") {
  const parsed = parseUrlSafely(rawUrl);
  return Boolean(parsed && CHATGPT_CLEANUP_HOSTNAMES.includes(parsed.hostname));
}

function normalizeCookieDomain(domain = "") {
  return String(domain || "").trim().replace(/^\.+/, "").toLowerCase();
}

function isChatGptCleanupCookieDomain(rawDomain = "") {
  const domain = normalizeCookieDomain(rawDomain);
  return Boolean(domain && CHATGPT_CLEANUP_COOKIE_ROOT_DOMAINS.some((root) => domain === root || domain.endsWith(`.${root}`)));
}

function buildCookieRemovalDetails(cookie) {
  if (!cookie?.name) return [];
  const domain = normalizeCookieDomain(cookie.domain);
  if (!domain) return [];
  const rawPath = String(cookie.path || "/");
  const path = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const schemes = cookie.secure ? ["https"] : ["https", "http"];
  return schemes.map((scheme) => {
    const details = {
      url: `${scheme}://${domain}${path}`,
      name: cookie.name,
    };
    if (cookie.storeId) details.storeId = cookie.storeId;
    if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
    return details;
  });
}

function summarizeCookieDomains(cookies = [], maxDomains = 4) {
  const counts = new Map();
  for (const cookie of cookies) {
    const domain = normalizeCookieDomain(cookie?.domain);
    if (!domain) continue;
    counts.set(domain, (counts.get(domain) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxDomains)
    .map(([domain, count]) => `${domain} x${count}`)
    .join(", ");
}

async function listChatGptCookies(stepLabel = "第一步") {
  if (!chrome.cookies?.getAll) {
    await addLog(`${stepLabel}：当前扩展没有 cookies 权限，无法枚举 ChatGPT/OpenAI Cookie。`, "warn");
    return { supported: false, cookies: [], matchedCount: 0, storeCount: 0 };
  }

  const targetCookies = [];
  const seen = new Set();
  for (const rootDomain of CHATGPT_CLEANUP_COOKIE_ROOT_DOMAINS) {
    const cookies = await chrome.cookies.getAll({ domain: rootDomain });
    for (const cookie of cookies) {
      if (!isChatGptCleanupCookieDomain(cookie.domain)) continue;
      const key = [cookie.storeId || "", cookie.domain, cookie.path, cookie.name, cookie.partitionKey ? JSON.stringify(cookie.partitionKey) : ""].join("\n");
      if (seen.has(key)) continue;
      seen.add(key);
      targetCookies.push(cookie);
    }
  }

  return {
    supported: true,
    cookies: targetCookies,
    matchedCount: targetCookies.length,
    storeCount: new Set(targetCookies.map((cookie) => cookie.storeId || "").filter(Boolean)).size,
  };
}

async function clearChatGptCookies(stepLabel = "第一步", inputCookies = null) {
  if (!chrome.cookies?.remove) {
    await addLog(`${stepLabel}：当前扩展没有 cookies 权限，已跳过显式 Cookie 清理。`, "warn");
    return { supported: false, beforeCount: 0, removedCount: 0, failedCount: 0, domainsSummary: "" };
  }

  const targetCookies = Array.isArray(inputCookies)
    ? inputCookies.filter((cookie) => isChatGptCleanupCookieDomain(cookie.domain))
    : (await listChatGptCookies(stepLabel)).cookies;
  let removedCount = 0;
  let failedCount = 0;

  for (const cookie of targetCookies) {
    const candidates = buildCookieRemovalDetails(cookie);
    let removed = false;
    for (const details of candidates) {
      try {
        const result = await chrome.cookies.remove(details);
        if (result) {
          removed = true;
          removedCount += 1;
          break;
        }
      } catch {
        // Try the next scheme/details.
      }
    }
    if (!removed) failedCount += 1;
  }

  return {
    supported: true,
    beforeCount: targetCookies.length,
    removedCount,
    failedCount,
    domainsSummary: summarizeCookieDomains(targetCookies),
  };
}

async function clearChatGptClientStorageOnOpenTabs(stepLabel = "第一步") {
  if (!chrome.scripting?.executeScript) return 0;
  const tabs = await chrome.tabs.query({});
  const targetTabs = tabs.filter((tab) => Number.isInteger(tab.id) && isChatGptCleanupUrl(tab.url || tab.pendingUrl));
  let cleared = 0;

  for (const tab of targetTabs) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async () => {
          try { localStorage.clear(); } catch {}
          try { sessionStorage.clear(); } catch {}
          try {
            if (self.caches?.keys) {
              const names = await caches.keys();
              await Promise.all(names.map((name) => caches.delete(name)));
            }
          } catch {}
          try {
            if (navigator.serviceWorker?.getRegistrations) {
              const registrations = await navigator.serviceWorker.getRegistrations();
              await Promise.all(registrations.map((registration) => registration.unregister()));
            }
          } catch {}
          try {
            if (indexedDB.databases) {
              const databases = await indexedDB.databases();
              await Promise.all(databases
                .map((database) => database?.name)
                .filter(Boolean)
                .map((name) => new Promise((resolve) => {
                  const request = indexedDB.deleteDatabase(name);
                  request.onsuccess = () => resolve();
                  request.onerror = () => resolve();
                  request.onblocked = () => resolve();
                })));
            }
          } catch {}
          return true;
        },
      });
      cleared += 1;
    } catch (error) {
      await addLog(`${stepLabel}：清理 ChatGPT 标签页 ${tab.id} 前端缓存失败：${error.message || String(error)}`, "warn");
    }
  }
  return cleared;
}

async function removeChatGptBrowsingData(stepLabel = "第一步") {
  if (!chrome.browsingData?.remove) {
    await addLog(`${stepLabel}：当前扩展没有 browsingData 权限，已跳过浏览器级数据清理。`, "warn");
    return false;
  }

  await new Promise((resolve, reject) => {
    chrome.browsingData.remove(
      {
        origins: CHATGPT_CLEANUP_ORIGINS,
        since: 0,
        originTypes: CHATGPT_CLEANUP_ORIGIN_TYPES,
      },
      {
        cookies: true,
        localStorage: true,
        indexedDB: true,
        cacheStorage: true,
        serviceWorkers: true,
        fileSystems: true,
        webSQL: true,
      },
      () => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve();
      }
    );
  });
  return true;
}

async function closeChatGptTabs() {
  const tabs = await chrome.tabs.query({});
  const tabIds = tabs
    .filter((tab) => Number.isInteger(tab.id) && isChatGptCleanupUrl(tab.url || tab.pendingUrl))
    .map((tab) => tab.id);
  if (tabIds.length) await chrome.tabs.remove(tabIds).catch(() => {});
  return tabIds.length;
}

async function cleanupChatGptResidualSession(options = {}) {
  const {
    stepLabel = "第一步",
    closeTabs = true,
  } = options;

  await addLog(`${stepLabel}：正在清理 ChatGPT/OpenAI 登录残留。`);
  const cookieSnapshotBefore = await listChatGptCookies(stepLabel);
  if (cookieSnapshotBefore.supported && cookieSnapshotBefore.matchedCount > 0) {
    await addLog(`${stepLabel}：清理前命中 ${cookieSnapshotBefore.matchedCount} 个 ChatGPT/OpenAI Cookie（${summarizeCookieDomains(cookieSnapshotBefore.cookies) || "无域名摘要"}）。`);
  }

  const frontendTabs = await clearChatGptClientStorageOnOpenTabs(stepLabel);
  const cookieCleanup = await clearChatGptCookies(stepLabel, cookieSnapshotBefore.cookies);
  const browsingDataRemoved = await removeChatGptBrowsingData(stepLabel).catch((error) => {
    addLog(`${stepLabel}：浏览器级数据清理失败：${error.message || String(error)}`, "warn");
    return false;
  });
  const closedTabs = closeTabs ? await closeChatGptTabs() : 0;
  const cookieSnapshotAfter = await listChatGptCookies(stepLabel);

  const result = {
    frontendTabs,
    closedTabs,
    browsingDataRemoved,
    cookieMatchedCount: cookieSnapshotBefore.matchedCount,
    cookieRemovedCount: cookieCleanup.removedCount,
    cookieFailedCount: cookieCleanup.failedCount,
    cookieRemainingCount: cookieSnapshotAfter.matchedCount,
    cookieDomainsSummary: cookieCleanup.domainsSummary,
  };

  await addLog(
    `${stepLabel}：ChatGPT/OpenAI 清理完成：关闭标签页 ${closedTabs} 个，清理前端缓存标签页 ${frontendTabs} 个，删除 Cookie ${result.cookieRemovedCount} 个，剩余 ${result.cookieRemainingCount} 个。`,
    result.cookieRemainingCount || result.cookieFailedCount ? "warn" : "ok"
  );
  return result;
}

async function openOrFocusInvite(url = START_URL, preferredTabId = null) {
  if (Number.isInteger(preferredTabId) && preferredTabId > 0) {
    try {
      const tab = await chrome.tabs.get(preferredTabId);
      if (tab?.id) {
        await chrome.tabs.update(tab.id, { active: true, url });
        if (tab.windowId) {
          await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
        }
        return { tabId: tab.id, reused: true, preferred: true };
      }
    } catch {
      // Fall back to finding an invite tab or opening a new one.
    }
  }

  const tabs = await chrome.tabs.query({});
  const inviteTab = tabs.find((tab) => {
    try {
      return new URL(tab.url || "").hostname === "invite.kyl23333.xyz";
    } catch {
      return false;
    }
  });

  if (inviteTab?.id) {
    await chrome.tabs.update(inviteTab.id, { active: true, url });
    if (inviteTab.windowId) {
      await chrome.windows.update(inviteTab.windowId, { focused: true }).catch(() => {});
    }
    return { tabId: inviteTab.id, reused: true };
  }

  const created = await chrome.tabs.create({ url, active: true });
  return { tabId: created.id, reused: false };
}

async function clearFlowState() {
  await chrome.storage.local.remove(FLOW_STATE_KEYS);
  await setValue(STORE.logs, []);
}

async function clearPerRunState() {
  await chrome.storage.local.remove(PER_RUN_STATE_KEYS);
  await deleteValue(STORE.callbackProcessing);
  await deleteValue(STORE.callbackFailed);
}

async function startNextRunFromExtension(options = {}) {
  const { tabId = null } = options;
  await clearPerRunState();
  const runTotal = normalizeRunTotal(await getValue(STORE.runTotal, 1));
  const runCompleted = Math.max(0, Math.trunc(Number(await getValue(STORE.runCompleted, 0)) || 0));
  const runStartedAt = Date.now();
  await chrome.storage.local.set({
    [STORE.enabled]: true,
    [STORE.panelOpen]: true,
    [STORE.flowStartedAt]: runStartedAt,
    [STORE.runStartedAt]: runStartedAt,
  });
  await addLog(`开始：第 ${runCompleted + 1}/${runTotal} 轮开始，先清理 ChatGPT，再打开 Kyl Invite。`);
  await cleanupChatGptResidualSession({ stepLabel: "第一步", closeTabs: true });
  await addLog("第一步：正在打开 Kyl Invite 并等待页面加载。");
  return openOrFocusInvite(START_URL, tabId);
}

async function startFullFlowFromExtension(options = {}) {
  const runTotal = normalizeRunTotal(options.runCount);
  const batchStartedAt = Date.now();
  await clearFlowState();
  await chrome.storage.local.set({
    [STORE.enabled]: true,
    [STORE.panelOpen]: true,
    [STORE.flowStartedAt]: batchStartedAt,
    [STORE.batchStartedAt]: batchStartedAt,
    [STORE.batchFinishedAt]: 0,
    [STORE.runTotal]: runTotal,
    [STORE.runCompleted]: 0,
    [STORE.createdAccounts]: [],
  });
  return startNextRunFromExtension({ tabId: options.tabId ?? null });
}

async function openInviteFromExtension() {
  await chrome.storage.local.set({
    [STORE.enabled]: false,
    [STORE.panelOpen]: true,
  });
  await deleteValue(STORE.flowStartedAt);
  await addLog("开始：打开 Kyl Invite 页面。");
  return openOrFocusInvite(START_URL);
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

async function fetchSub2ApiGroups() {
  const settings = await getSettings();
  const path = `admin/groups?page=1&page_size=100&status=&sort_by=sort_order&sort_order=asc&timezone=${encodeURIComponent("Asia/Shanghai")}`;
  const data = await requestSub2Api(settings, path, { method: "GET" });
  const items = Array.isArray(data?.items)
    ? data.items
    : (Array.isArray(data) ? data : []);
  return items.filter((group) => String(group?.platform || "").toLowerCase() === "openai");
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

function buildSub2ApiApiUrl(settings, path) {
  const root = normalizeSub2ApiApiRoot(settings.sub2apiUrl).replace(/\/+$/, "");
  const normalizedPath = String(path || "").replace(/^\/+/, "");
  return `${root}/${normalizedPath}`;
}

async function getSettings() {
  const saved = await getValue(STORE.settings, {});
  return {
    ...DEFAULT_SETTINGS,
    ...(saved && typeof saved === "object" ? saved : {}),
  };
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
  const parsed = new URL(String(rawUrl || "").trim());
  const code = String(parsed.searchParams.get("code") || "").trim();
  const state = String(parsed.searchParams.get("state") || "").trim();
  if (!isLocalhostOAuthCallbackUrl(rawUrl)) {
    throw new Error("Callback URL 必须是 localhost/127.0.0.1 的 /auth/callback，并包含 code 和 state。");
  }
  return {
    url: parsed.toString(),
    code,
    state,
    redirectUri: `${parsed.origin}${parsed.pathname}`,
  };
}

async function httpRequest(details) {
  const response = await fetch(details.url, {
    method: details.method || "GET",
    headers: details.headers || {},
    body: details.data,
  });
  return {
    status: response.status,
    statusText: response.statusText,
    responseText: await response.text(),
  };
}

async function requestSub2Api(settings, path, options = {}) {
  const apiKey = String(settings.sub2apiApiKey || "").trim();
  if (!apiKey) throw new Error("请先填写 SUB2API API Key。");

  const url = buildSub2ApiApiUrl(settings, path);
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  const baseHeaders = {
    Accept: "application/json",
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  async function send(headers) {
    const response = await httpRequest({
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

async function createSub2ApiAccount(callbackUrl) {
  const settings = await getSettings();
  const sessionId = await getValue(STORE.sessionId, "");
  const expectedState = await getValue(STORE.oauthState, "");
  const selectedEmail = await getValue(STORE.selectedAccountEmail, "");

  if (!sessionId) throw new Error("缺少 SUB2API session_id，请重新开始流程。");
  if (!selectedEmail) throw new Error("缺少第六步记录的 Kyl 账号邮箱，停止创建 SUB2API 账号。");

  const callback = parseLocalhostCallback(callbackUrl);
  if (expectedState && expectedState !== callback.state) {
    throw new Error("回调 state 与生成授权链接时的 state 不一致，请重新开始流程。");
  }

  await addLog("第九步：正在通过 SUB2API exchange-code 换取 OAuth credentials。");
  const credentials = await requestSub2Api(settings, "admin/openai/exchange-code", {
    method: "POST",
    body: {
      session_id: String(sessionId || "").trim(),
      code: callback.code,
      state: callback.state,
    },
  });

  await addLog("第十步：正在创建 SUB2API OpenAI OAuth 账号。");
  const created = await requestSub2Api(settings, "admin/accounts", {
    method: "POST",
    body: {
      name: selectedEmail,
      notes: "",
      platform: "openai",
      type: "oauth",
      credentials: {
        ...(credentials || {}),
        model_mapping: buildModelMapping(settings),
      },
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
  await addLog(`第十步：本轮流程完成，账号邮箱：${selectedEmail}，SUB2API 账号：#${savedAccountId}`, "ok");
  return { accountId: savedAccountId, email: selectedEmail, callbackUrl: callback.url, created };
}

async function finishRunAndMaybeContinue(result, options = {}) {
  const runTotal = normalizeRunTotal(await getValue(STORE.runTotal, 1));
  const previousCompleted = Math.max(0, Math.trunc(Number(await getValue(STORE.runCompleted, 0)) || 0));
  const runCompleted = Math.min(previousCompleted + 1, runTotal);
  const now = Date.now();
  const runStartedAt = Number(await getValue(STORE.runStartedAt, 0)) || Number(await getValue(STORE.flowStartedAt, 0)) || now;
  const durationMs = Math.max(0, now - runStartedAt);
  const selectedEmail = String(result?.email || await getValue(STORE.selectedAccountEmail, "") || "").trim();
  const accountId = result?.accountId || await getValue(STORE.createdAccountId, "unknown");
  const existing = await getValue(STORE.createdAccounts, []);
  const createdAccounts = [
    ...(Array.isArray(existing) ? existing : []),
    {
      index: runCompleted,
      email: selectedEmail,
      accountId,
      callbackUrl: result?.callbackUrl || await getValue(STORE.callbackUrl, ""),
      startedAt: runStartedAt,
      finishedAt: now,
      durationMs,
      ts: now,
    },
  ];
  await chrome.storage.local.set({
    [STORE.runCompleted]: runCompleted,
    [STORE.createdAccounts]: createdAccounts,
  });
  const completedDurations = createdAccounts
    .map((item) => Number(item?.durationMs || 0))
    .filter((value) => Number.isFinite(value) && value > 0);
  const averageDurationMs = completedDurations.length
    ? completedDurations.reduce((sum, value) => sum + value, 0) / completedDurations.length
    : 0;
  await addLog(
    `统计：第 ${runCompleted}/${runTotal} 个账号完成，本轮耗时 ${formatDuration(durationMs)}，平均 ${formatDuration(averageDurationMs)}。`,
    "ok"
  );

  if (runCompleted < runTotal) {
    await addLog(`开始：第 ${runCompleted}/${runTotal} 轮已完成，准备继续下一轮。`, "ok");
    return startNextRunFromExtension({ tabId: options.tabId ?? null });
  }

  const batchStartedAt = Number(await getValue(STORE.batchStartedAt, 0)) || now;
  const batchFinishedAt = Date.now();
  await chrome.storage.local.set({
    [STORE.enabled]: false,
    [STORE.batchFinishedAt]: batchFinishedAt,
  });
  await addLog(`完成：全部 ${runCompleted}/${runTotal} 轮已完成，总耗时 ${formatDuration(batchFinishedAt - batchStartedAt)}。`, "ok");
  return { done: true, runCompleted, runTotal, createdAccounts };
}

async function processCallbackUrl(callbackUrl, options = {}) {
  if (!isLocalhostOAuthCallbackUrl(callbackUrl)) return false;
  if (processingCallbackUrls.has(callbackUrl)) return true;
  const processing = await getValue(STORE.callbackProcessing, null);
  if (processing?.url === callbackUrl && Date.now() - Number(processing.ts || 0) < CALLBACK_PROCESSING_TTL_MS) {
    return true;
  }
  const failed = await getValue(STORE.callbackFailed, null);
  if (failed?.url === callbackUrl) {
    return true;
  }
  const createdAccounts = await getValue(STORE.createdAccounts, []);
  if (Array.isArray(createdAccounts) && createdAccounts.some((item) => item?.callbackUrl === callbackUrl)) {
    return true;
  }
  const savedCallbackUrl = await getValue(STORE.callbackUrl, "");
  const createdAccountId = await getValue(STORE.createdAccountId, "");
  if (createdAccountId && savedCallbackUrl === callbackUrl) {
    return true;
  }

  const claim = {
    url: callbackUrl,
    ts: Date.now(),
    nonce: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  };
  processingCallbackUrls.add(callbackUrl);
  await setValue(STORE.callbackProcessing, claim);
  const savedClaim = await getValue(STORE.callbackProcessing, null);
  if (savedClaim?.url !== callbackUrl || savedClaim?.nonce !== claim.nonce) {
    processingCallbackUrls.delete(callbackUrl);
    return true;
  }

  await setValue(STORE.callbackUrl, callbackUrl);
  await addLog(`第九步：${summarizeCallbackUrl(callbackUrl)}`, "ok");
  try {
    const result = await createSub2ApiAccount(callbackUrl);
    await finishRunAndMaybeContinue(result, options);
    await deleteValue(STORE.callbackProcessing);
  } catch (error) {
    await deleteValue(STORE.callbackProcessing);
    await setValue(STORE.callbackFailed, { url: callbackUrl, ts: Date.now(), error: error.message || String(error) });
    await addLog(`错误：${error.message}`, "error");
    throw error;
  } finally {
    processingCallbackUrls.delete(callbackUrl);
  }
  return true;
}

function callbackFromNavigation(details) {
  if (!details || details.frameId !== 0) return "";
  return isLocalhostOAuthCallbackUrl(details.url) ? details.url : "";
}

function callbackFromTabUpdate(tabId, changeInfo, tab) {
  const candidates = [changeInfo?.url, tab?.url];
  return candidates.find(isLocalhostOAuthCallbackUrl) || "";
}

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  const callbackUrl = callbackFromNavigation(details);
  if (callbackUrl) processCallbackUrl(callbackUrl, { tabId: details.tabId }).catch(() => {});
});

chrome.webNavigation.onCommitted.addListener((details) => {
  const callbackUrl = callbackFromNavigation(details);
  if (callbackUrl) processCallbackUrl(callbackUrl, { tabId: details.tabId }).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const callbackUrl = callbackFromTabUpdate(tabId, changeInfo, tab);
  if (callbackUrl) processCallbackUrl(callbackUrl, { tabId }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message?.type === "KYLAUTO_HTTP_REQUEST") {
      return httpRequest(message.details || {});
    }

    if (message?.type === "KYLAUTO_START_CALLBACK_WATCH") {
      await addLog("第八步：扩展已开始监听 localhost OAuth callback。");
      return { listening: true, tabId: sender?.tab?.id ?? null };
    }

    if (message?.type === "KYLAUTO_PROCESS_CALLBACK") {
      return processCallbackUrl(message.callbackUrl || "", { tabId: sender?.tab?.id ?? null });
    }

    if (message?.type === "KYLAUTO_FETCH_GROUPS") {
      return fetchSub2ApiGroups();
    }

    if (message?.type === "KYLAUTO_START_FULL_FLOW") {
      return startFullFlowFromExtension({ runCount: message.runCount, tabId: sender?.tab?.id ?? null });
    }

    if (message?.type === "KYLAUTO_OPEN_INVITE") {
      return openInviteFromExtension();
    }

    if (message?.type === "KYLAUTO_CLEAR_FLOW_STATE") {
      await clearFlowState();
      await addLog("开始：状态已清空。");
      return true;
    }

    if (message?.type === "KYLAUTO_CLEAN_CHATGPT") {
      return cleanupChatGptResidualSession({ stepLabel: "第一步", closeTabs: true });
    }

    return null;
  })()
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
  return true;
});

if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}
