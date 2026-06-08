const DEFAULT_SUB2API_URL = "https://sub2api.kunstone.com";
const DEFAULT_MODELS = "gpt-5.4,gpt-5.5";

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

const STEPS = [
  ["第一步", "清理 ChatGPT/OpenAI 登录残留，打开 Kyl Invite。"],
  ["第二步", "点击“前往领取优惠”。"],
  ["第三步", "按配置入口后缀选择“使用此入口”；未填写则随机，只记录入口后缀。"],
  ["第四步", "进入 OAuth provider 页面后点击 Kyl provider 链接。"],
  ["第五步", "进入 Kyl 授权账号页，等待账号列表出现。"],
  ["第六步", "只选择“尚未使用”且邮箱后缀一致的账号并点击登录。"],
  ["第七步", "判定 Kyl 登录成功。"],
  ["第八步", "生成 SUB2API OAuth，并固定复用第六步记录的完整账号。"],
  ["第九步", "捕获 localhost callback，执行 exchange-code。"],
  ["第十步", "创建 SUB2API OpenAI OAuth 账号。"],
];

const SETTING_IDS = [
  "sub2apiUrl",
  "sub2apiApiKey",
  "offerDomain",
  "models",
  "concurrency",
  "priority",
  "groupIds",
];
const TAB_STORAGE_KEY = "kyl_sidepanel_active_tab";
const TAB_NAMES = new Set(["run", "settings", "logs"]);
let cachedGroups = [];
let renderTimer = null;

function normalizeRunCount(value) {
  const numeric = Math.trunc(Number(value));
  if (!Number.isFinite(numeric) || numeric < 1) return 1;
  return Math.min(numeric, 999);
}

function htmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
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

async function getAllState() {
  return chrome.storage.local.get(Object.values(STORE));
}

function getSettingsFromState(state) {
  const saved = state[STORE.settings];
  return {
    ...DEFAULT_SETTINGS,
    ...(saved && typeof saved === "object" ? saved : {}),
  };
}

function fillSettings(settings) {
  for (const id of SETTING_IDS) {
    const input = document.getElementById(id);
    if (input) input.value = settings[id] ?? DEFAULT_SETTINGS[id] ?? "";
  }
}

function readSettings() {
  return {
    sub2apiUrl: document.getElementById("sub2apiUrl").value.trim() || DEFAULT_SUB2API_URL,
    sub2apiApiKey: document.getElementById("sub2apiApiKey").value.trim(),
    offerDomain: document.getElementById("offerDomain").value.trim(),
    models: document.getElementById("models").value.trim() || DEFAULT_MODELS,
    concurrency: Math.max(0, Math.trunc(Number(document.getElementById("concurrency").value || 1))),
    priority: Math.max(0, Math.trunc(Number(document.getElementById("priority").value || 1))),
    groupIds: document.getElementById("groupIds").value.trim(),
  };
}

async function saveSettings() {
  await chrome.storage.local.set({ [STORE.settings]: readSettings() });
}

function parseGroupIds(value = "") {
  return String(value || "")
    .split(/[\s,，]+/)
    .map((item) => Math.trunc(Number(item)))
    .filter((item) => Number.isFinite(item) && item > 0);
}

function setActiveTab(name, persist = true) {
  const tabName = TAB_NAMES.has(name) ? name : "run";
  document.querySelectorAll("[data-tab-target]").forEach((button) => {
    button.classList.toggle("active", button.dataset.tabTarget === tabName);
  });
  document.querySelectorAll("[data-tab-page]").forEach((page) => {
    page.classList.toggle("active", page.dataset.tabPage === tabName);
  });
  if (persist) localStorage.setItem(TAB_STORAGE_KEY, tabName);
}

function getActiveTab() {
  return localStorage.getItem(TAB_STORAGE_KEY) || "run";
}

function renderSteps() {
  document.getElementById("steps").innerHTML = STEPS.map(([no, text]) => `
    <tr>
      <th scope="row">${htmlEscape(no)}</th>
      <td>${htmlEscape(text)}</td>
    </tr>
  `).join("");
}

function renderState(state) {
  const runTotal = normalizeRunCount(state[STORE.runTotal]);
  const runCompleted = Math.max(0, Math.trunc(Number(state[STORE.runCompleted] || 0)) || 0);
  const createdRows = Array.isArray(state[STORE.createdAccounts]) ? state[STORE.createdAccounts] : [];
  const batchStartedAt = Number(state[STORE.batchStartedAt] || 0);
  const batchFinishedAt = Number(state[STORE.batchFinishedAt] || 0);
  const runStartedAt = Number(state[STORE.runStartedAt] || 0);
  const now = Date.now();
  const totalElapsedMs = batchStartedAt ? (batchFinishedAt || now) - batchStartedAt : 0;
  const currentRunElapsedMs = runStartedAt && state[STORE.enabled] ? now - runStartedAt : 0;
  const completedDurations = createdRows
    .map((item) => Number(item?.durationMs || 0))
    .filter((value) => Number.isFinite(value) && value > 0);
  const averageDurationMs = completedDurations.length
    ? completedDurations.reduce((sum, value) => sum + value, 0) / completedDurations.length
    : 0;
  const stateRows = [
    ["启用", state[STORE.enabled] ? "是" : "否"],
    ["运行进度", `${runCompleted}/${runTotal}`],
    ["总耗时", totalElapsedMs ? formatDuration(totalElapsedMs) : "未开始"],
    ["平均耗时", averageDurationMs ? formatDuration(averageDurationMs) : "暂无"],
    ["本轮耗时", currentRunElapsedMs ? formatDuration(currentRunElapsedMs) : "未运行"],
    ["目标后缀", state[STORE.selectedDomain] ? `@${state[STORE.selectedDomain]}` : "未记录"],
    ["后缀入口", state[STORE.offerEntryClicked] ? "已点击" : "未点击"],
    ["登录提交", state[STORE.kylLoginSubmitted] ? "已提交" : "未提交"],
    ["Kyl 登录", state[STORE.kylLoginDone] ? "已完成" : "未完成"],
    ["SUB2API", state[STORE.sub2apiOAuthStarted] ? "OAuth 已启动" : "等待 Kyl 登录"],
    ["Account", state[STORE.createdAccountId] ? `#${state[STORE.createdAccountId]}` : "未创建"],
    ["选中账号", state[STORE.selectedAccountEmail] || "未选择", true],
    ["Session", state[STORE.sessionId] || "未生成", true],
    ["OAuth URL", state[STORE.oauthUrl] || "未生成", true],
    ["Callback", state[STORE.callbackUrl] || "未捕获", true],
  ];

  document.getElementById("state").innerHTML = stateRows.map(([key, value, wide]) => `
    <div class="state-item${wide ? " wide" : ""}">
      <span class="state-key">${htmlEscape(key)}</span>
      <span class="state-value">${htmlEscape(value)}</span>
    </div>
  `).join("");
}

function renderResults(state) {
  const rows = Array.isArray(state[STORE.createdAccounts]) ? state[STORE.createdAccounts] : [];
  document.getElementById("results").innerHTML = rows.length
    ? rows.slice().reverse().map((item) => `
        <tr>
          <td>${htmlEscape(item.index || "")}</td>
          <td>${htmlEscape(item.email || "")}</td>
          <td>${htmlEscape(item.accountId ? `#${item.accountId}` : "")}</td>
          <td>${htmlEscape(item.durationMs ? formatDuration(item.durationMs) : "")}</td>
        </tr>
      `).join("")
    : '<tr><td colspan="4" class="empty-cell">暂无结果</td></tr>';
}

function renderGroups(groups = []) {
  const selected = new Set(parseGroupIds(document.getElementById("groupIds")?.value || "").map(String));
  document.getElementById("groups").innerHTML = groups.length
    ? groups.map((group) => {
        const id = String(group?.id || "");
        const active = selected.has(id);
        const name = group?.name || `#${id}`;
        return `
          <tr>
            <td><button type="button" class="btn small${active ? " primary" : ""}" data-group-id="${htmlEscape(id)}">${active ? "已选" : "选择"}</button></td>
            <td>${htmlEscape(name)}</td>
            <td>${htmlEscape(id)}</td>
          </tr>
        `;
      }).join("")
    : '<tr><td colspan="3" class="empty-cell">未加载分组</td></tr>';
}

function renderLogs(state) {
  const logs = Array.isArray(state[STORE.logs]) ? state[STORE.logs] : [];
  const filterInfo = document.getElementById("filterInfo")?.checked ?? true;
  const filterWarn = document.getElementById("filterWarn")?.checked ?? true;
  const filterError = document.getElementById("filterError")?.checked ?? true;
  const filterOk = document.getElementById("filterOk")?.checked ?? true;

  const filteredLogs = logs.filter((entry) => {
    const level = entry.level || "info";
    if (level === "info" && !filterInfo) return false;
    if (level === "warn" && !filterWarn) return false;
    if (level === "error" && !filterError) return false;
    if (level === "ok" && !filterOk) return false;
    return true;
  });

  document.getElementById("logs").innerHTML = filteredLogs.slice(-120).reverse().map((entry) => {
    const level = entry.level || "info";
    return `
      <tr class="log ${htmlEscape(level)}">
        <td class="log-time">${htmlEscape(entry.time || "")}</td>
        <td class="log-level">${htmlEscape(level)}</td>
        <td class="log-msg">${htmlEscape(entry.message || "")}</td>
      </tr>
    `;
  }).join("") || '<tr><td colspan="3" class="empty-cell">暂无日志</td></tr>';
}

async function render() {
  const state = await getAllState();
  renderState(state);
  renderResults(state);
  renderLogs(state);
  scheduleRenderTick(Boolean(state[STORE.enabled]));
  return state;
}

function scheduleRenderTick(active) {
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  if (!active) return;
  renderTimer = setTimeout(() => {
    render().catch((error) => {
      console.error(error);
    });
  }, 1000);
}

async function startFullFlow() {
  await saveSettings();
  const runCount = normalizeRunCount(document.getElementById("runCount")?.value || 1);
  setActiveTab("logs");
  await sendRuntimeMessage({ type: "KYLAUTO_START_FULL_FLOW", runCount });
  await render();
}

async function refreshGroups() {
  await saveSettings();
  document.getElementById("groups").innerHTML = '<tr><td colspan="3" class="empty-cell">加载中...</td></tr>';
  const groups = await sendRuntimeMessage({ type: "KYLAUTO_FETCH_GROUPS" });
  cachedGroups = Array.isArray(groups) ? groups : [];
  renderGroups(cachedGroups);
}

async function toggleGroup(button) {
  const id = String(button.dataset.groupId || "").trim();
  if (!id) return;
  const input = document.getElementById("groupIds");
  const selected = new Set(parseGroupIds(input.value).map(String));
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  input.value = [...selected].join(",");
  await saveSettings();
  renderGroups(cachedGroups);
}

async function cleanChatGpt() {
  await sendRuntimeMessage({ type: "KYLAUTO_CLEAN_CHATGPT" });
  await render();
}

async function openInvite() {
  await saveSettings();
  await sendRuntimeMessage({ type: "KYLAUTO_OPEN_INVITE" });
  await render();
}

async function clearState() {
  await sendRuntimeMessage({ type: "KYLAUTO_CLEAR_FLOW_STATE" });
  setActiveTab("run");
  await render();
}

async function clearLogs() {
  await chrome.storage.local.set({ [STORE.logs]: [] });
  await render();
}

async function copyCallback() {
  const state = await getAllState();
  const callbackUrl = state[STORE.callbackUrl] || "";
  if (callbackUrl) await navigator.clipboard.writeText(callbackUrl);
}

document.getElementById("startFlow").addEventListener("click", startFullFlow);
document.getElementById("cleanChatgpt").addEventListener("click", cleanChatGpt);
document.getElementById("openInvite").addEventListener("click", openInvite);
document.getElementById("refresh").addEventListener("click", render);
document.getElementById("saveSettings").addEventListener("click", async () => {
  await saveSettings();
  await render();
});
document.getElementById("clearState").addEventListener("click", clearState);
document.getElementById("clearLogs").addEventListener("click", clearLogs);
document.getElementById("copyCallback").addEventListener("click", copyCallback);
document.getElementById("refreshGroups").addEventListener("click", refreshGroups);
document.getElementById("groups").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-group-id]");
  if (button) await toggleGroup(button);
});
document.querySelectorAll("[data-tab-target]").forEach((button) => {
  button.addEventListener("click", () => setActiveTab(button.dataset.tabTarget));
});
document.querySelectorAll(".log-filters input[type=checkbox]").forEach((checkbox) => {
  checkbox.addEventListener("change", () => {
    render().catch((error) => {
      console.error(error);
    });
  });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && Object.keys(changes).some((key) => Object.values(STORE).includes(key))) {
    render().catch((error) => {
      document.getElementById("logs").textContent = error.message || String(error);
    });
    if (changes[STORE.enabled]?.newValue === true) {
      setActiveTab("logs", false);
    }
    if (changes[STORE.createdAccounts]) {
      setActiveTab("run", false);
    }
  }
});

(async () => {
  setActiveTab(getActiveTab(), false);
  renderSteps();
  const state = await getAllState();
  fillSettings(getSettingsFromState(state));
  document.getElementById("runCount").value = normalizeRunCount(state[STORE.runTotal] || 1);
  renderGroups([]);
  renderState(state);
  renderResults(state);
  renderLogs(state);
})();
