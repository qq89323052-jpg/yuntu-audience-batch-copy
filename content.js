(function () {
  "use strict";

  const core = globalThis.YuntuAudienceBatchCore;
  if (!core) return;
  if (window.__qcYuntuBatchLoaded) return;
  window.__qcYuntuBatchLoaded = true;

  const JOB_KEY = "yuntuAudienceBatchJob";
  const TOKEN_KEY = "yuntuAudienceBatchToken";
  const MAX_NAME_LEN = 30;

  let working = false;
  let lastRoute = "";
  let formRendered = false;
  let pendingDraft = null;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function normalizeText(value) {
    return core.normalizeText(value);
  }

  function visible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function textOf(el) {
    return normalizeText(el && (el.innerText || el.textContent));
  }

  function clickElement(el) {
    if (!el) return;
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    el.click();
  }

  function setInputValue(input, value) {
    if (!input) return;
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
    if (proto && proto.set) proto.set.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function isCreatePage() {
    return location.pathname.indexOf("/analysis/audience/create") !== -1;
  }

  function isListPage() {
    return location.pathname.indexOf("/analysis/audience/list") !== -1;
  }

  function isAudiencePage() {
    return isCreatePage() || isListPage();
  }

  function getSourceId() {
    try {
      return normalizeText(new URLSearchParams(location.search).get("fromId"));
    } catch (error) {
      return "";
    }
  }

  function listUrl() {
    const url = new URL("https://yuntu.oceanengine.com/yuntu_lite/analysis/audience/list");
    try {
      const aadvid = new URL(location.href).searchParams.get("aadvid");
      if (aadvid) url.searchParams.set("aadvid", aadvid);
    } catch (error) {}
    return url.toString();
  }

  function getJob() {
    return new Promise((resolve) => {
      chrome.storage.local.get([JOB_KEY], (result) => resolve(result ? result[JOB_KEY] || null : null));
    });
  }

  function setJob(job) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [JOB_KEY]: job }, () => resolve());
    });
  }

  function clearJob() {
    return new Promise((resolve) => {
      chrome.storage.local.remove([JOB_KEY], () => resolve());
    });
  }

  function getToken() {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function setToken(id) {
    try {
      sessionStorage.setItem(TOKEN_KEY, id);
    } catch (error) {}
  }

  function clearToken() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch (error) {}
  }

  async function waitFor(fn, timeoutMs, intervalMs) {
    const deadline = Date.now() + (timeoutMs || 5000);
    while (Date.now() < deadline) {
      try {
        const value = fn();
        if (value) return value;
      } catch (error) {}
      await sleep(intervalMs || 150);
    }
    return null;
  }

  function panel() {
    return document.getElementById("qc-yuntu-panel");
  }

  function launchButton() {
    return document.getElementById("qc-yuntu-launch");
  }

  function panelVisible() {
    const box = panel();
    return Boolean(box && box.style.display !== "none");
  }

  function ensureLaunch() {
    if (launchButton()) return launchButton();
    const button = document.createElement("button");
    button.id = "qc-yuntu-launch";
    button.type = "button";
    button.textContent = "云图批量换包";
    button.addEventListener("click", () => togglePanel());
    document.documentElement.appendChild(button);
    return button;
  }

  function ensurePanel() {
    let box = panel();
    if (box) return box;
    box = document.createElement("div");
    box.id = "qc-yuntu-panel";
    box.style.display = "none";
    box.innerHTML =
      "<h2>巨量云图人群包批量换包</h2>" +
      "<div class='qc-yuntu-desc'>在「复制」打开的新建页里，选一个运算池里已有人群删掉，再逐个换成下面的人群包并创建新人群。</div>" +
      "<div class='qc-yuntu-form'>" +
      "<label>要替换掉的已有人群</label>" +
      "<div class='qc-yuntu-pool-items'></div>" +
      "<label>换进去的人群包（名称或ID，一行一个）</label>" +
      "<textarea class='qc-yuntu-replacements' placeholder='每行一个人群包名称或ID'></textarea>" +
      "<div class='qc-yuntu-note'>新人群名称用换进去的人群包名称，超过30字会截断。</div>" +
      "<div class='qc-yuntu-actions'>" +
      "<button type='button' class='qc-yuntu-primary qc-yuntu-check'>检查清单</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-close'>关闭</button>" +
      "</div>" +
      "<div class='qc-yuntu-error'></div>" +
      "<div class='qc-yuntu-summary qc-yuntu-hidden'></div>" +
      "<div class='qc-yuntu-actions qc-yuntu-confirm-row qc-yuntu-hidden'>" +
      "<button type='button' class='qc-yuntu-primary qc-yuntu-start'>确认并开始</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-cancel'>先不开始</button>" +
      "</div>" +
      "</div>" +
      "<div class='qc-yuntu-status qc-yuntu-hidden'></div>" +
      "<div class='qc-yuntu-actions qc-yuntu-status-row qc-yuntu-hidden'>" +
      "<button type='button' class='qc-yuntu-primary qc-yuntu-continue'>继续</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-restart'>重新开启</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-close-status'>关闭</button>" +
      "</div>";
    document.documentElement.appendChild(box);
    box.querySelector(".qc-yuntu-check").addEventListener("click", () => {
      onCheck().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-close").addEventListener("click", closePanel);
    box.querySelector(".qc-yuntu-start").addEventListener("click", () => {
      onStart().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-cancel").addEventListener("click", clearDraft);
    box.querySelector(".qc-yuntu-continue").addEventListener("click", () => {
      onContinue().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-restart").addEventListener("click", () => {
      onRestart().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-close-status").addEventListener("click", closePanel);
    box.querySelector(".qc-yuntu-replacements").addEventListener("input", clearDraft);
    box.querySelector(".qc-yuntu-pool-items").addEventListener("change", clearDraft);
    return box;
  }

  function reportUiError(error) {
    const box = panel();
    if (!box) return;
    const message = error && error.message ? error.message : String(error || "未知错误");
    const errorNode = box.querySelector(".qc-yuntu-error");
    if (errorNode) errorNode.textContent = message;
  }

  function clearDraft() {
    pendingDraft = null;
    const box = panel();
    if (!box) return;
    box.querySelector(".qc-yuntu-summary").classList.add("qc-yuntu-hidden");
    box.querySelector(".qc-yuntu-confirm-row").classList.add("qc-yuntu-hidden");
    box.querySelector(".qc-yuntu-error").textContent = "";
  }

  function setHidden(node, hidden) {
    if (!node) return;
    if (hidden) node.classList.add("qc-yuntu-hidden");
    else node.classList.remove("qc-yuntu-hidden");
  }

  function showForm() {
    const box = panel();
    if (!box) return;
    setHidden(box.querySelector(".qc-yuntu-form"), false);
    setHidden(box.querySelector(".qc-yuntu-status"), true);
    setHidden(box.querySelector(".qc-yuntu-status-row"), true);
  }

  function showStatus(job) {
    const box = panel();
    if (!box) return;
    setHidden(box.querySelector(".qc-yuntu-form"), true);
    setHidden(box.querySelector(".qc-yuntu-status"), false);
    setHidden(box.querySelector(".qc-yuntu-status-row"), false);
    const status = box.querySelector(".qc-yuntu-status");
    let text = core.progressText(job);
    const owner = getToken() === job.id;
    if (job.status === "running" && !owner) text += "\n（任务正在另一个标签页处理）";
    status.textContent = text;
    const cont = box.querySelector(".qc-yuntu-continue");
    const restart = box.querySelector(".qc-yuntu-restart");
    setHidden(cont, job.status !== "stopped");
    setHidden(restart, job.status === "running" && owner);
  }

  function updateLaunch(job) {
    const button = ensureLaunch();
    if (!isAudiencePage()) {
      button.style.display = "none";
      return;
    }
    if (isListPage() && !job) {
      button.style.display = "none";
      return;
    }
    button.style.display = "";
    if (job) button.textContent = "云图批量换包 · " + job.completed + "/" + job.replacements.length;
    else button.textContent = "云图批量换包";
  }

  function syncPanel(job) {
    const box = panel();
    updateLaunch(job);
    if (!box) return;
    if (!isAudiencePage()) {
      box.style.display = "none";
      return;
    }
    if (job) {
      showStatus(job);
      return;
    }
    if (isCreatePage()) {
      showForm();
      if (!formRendered) renderPoolItems();
      return;
    }
    box.style.display = "none";
  }

  async function openPanel() {
    ensureLaunch();
    const box = ensurePanel();
    const wasHidden = box.style.display === "none";
    box.style.display = "";
    if (wasHidden) formRendered = false;
    const job = await getJob();
    syncPanel(job);
  }

  function closePanel() {
    const box = panel();
    if (box) box.style.display = "none";
  }

  function togglePanel() {
    if (panelVisible()) closePanel();
    else openPanel().catch(reportUiError);
  }

  function parsePoolItemText(text) {
    const value = normalizeText(text);
    let match = value.match(/人群名称\s*[:：]\s*(.+?)[、,]\s*人群ID\s*[:：]\s*(\d+)/);
    if (match) return { name: normalizeText(match[1]), id: match[2] };
    match = value.match(/已有人群\s*(.+?)\(ID\s*[:：]\s*(\d+)\)/);
    if (match) return { name: normalizeText(match[1]), id: match[2] };
    match = value.match(/(?:^|\s)(.+?)\s*\(ID\s*[:：]\s*(\d+)\)/);
    if (match) return { name: normalizeText(match[1]), id: match[2] };
    return { name: "", id: "" };
  }

  function readPoolItems() {
    const containers = Array.from(document.querySelectorAll(".poolContainer-NceGa9")).filter(visible);
    const out = [];
    containers.forEach((container, index) => {
      const head = container.querySelector(".poolHead-UlxKvi");
      const match = textOf(head).match(/运算池\s*(\d+)/);
      const pool = match ? Number(match[1]) : index + 1;
      Array.from(container.querySelectorAll(".tagItem-Rx4b9b")).forEach((node) => {
        if (!visible(node)) return;
        const parsed = parsePoolItemText(textOf(node));
        if (!parsed.id) return;
        out.push({ pool: pool, name: parsed.name, id: parsed.id, node: node, container: container });
      });
    });
    return out;
  }

  function findPoolItem(id, name) {
    const items = readPoolItems();
    const wantId = normalizeText(id);
    const wantName = normalizeText(name);
    if (wantId) {
      const byId = items.find((item) => item.id === wantId);
      if (byId) return byId;
    }
    if (wantName) return items.find((item) => item.name === wantName) || null;
    return null;
  }

  function renderPoolItems() {
    const box = panel();
    const container = box && box.querySelector(".qc-yuntu-pool-items");
    if (!container) return;
    container.innerHTML = "";
    const items = readPoolItems();
    if (!items.length) {
      container.textContent = "没有读到运算池里的已有人群。请确认当前是「复制」打开的「新建人群」页。";
      formRendered = true;
      return;
    }
    items.forEach((item) => {
      const label = document.createElement("label");
      label.className = "qc-yuntu-pool-item";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "qc-yuntu-remove";
      input.value = item.pool + "|" + item.id;
      const text = document.createElement("span");
      text.textContent = "运算池" + item.pool + " · " + (item.name || "未命名") + "（ID:" + item.id + "）";
      label.appendChild(input);
      label.appendChild(text);
      container.appendChild(label);
    });
    formRendered = true;
  }

  async function onCheck() {
    const box = panel();
    const errorNode = box.querySelector(".qc-yuntu-error");
    errorNode.textContent = "";
    setHidden(box.querySelector(".qc-yuntu-summary"), true);
    setHidden(box.querySelector(".qc-yuntu-confirm-row"), true);
    pendingDraft = null;
    if (!isCreatePage()) {
      errorNode.textContent = "请先从人群列表点「复制」打开「新建人群」页。";
      return;
    }
    const sourceId = getSourceId();
    if (!sourceId) {
      errorNode.textContent = "当前地址没有 fromId，请从人群列表点「复制」打开新建页。";
      return;
    }
    const selected = box.querySelector('input[name="qc-yuntu-remove"]:checked');
    if (!selected) {
      errorNode.textContent = "请选一个要替换掉的已有人群。";
      return;
    }
    const parts = selected.value.split("|");
    const pool = Number(parts[0]);
    const id = parts[1];
    const item = readPoolItems().find((entry) => entry.pool === pool && entry.id === id);
    if (!item) {
      errorNode.textContent = "已选的人群包不在当前运算池里了，请关闭面板后重新打开。";
      return;
    }
    const replacements = core.parseReplacements(box.querySelector(".qc-yuntu-replacements").value);
    if (!replacements.length) {
      errorNode.textContent = "请至少填写一个要换进去的人群包。";
      return;
    }
    pendingDraft = {
      sourceId: sourceId,
      remove: { name: item.name, id: item.id, pool: item.pool },
      replacements: replacements,
    };
    const preview = replacements.slice(0, 20).map((value, index) => index + 1 + ". " + value);
    const summary = box.querySelector(".qc-yuntu-summary");
    summary.textContent =
      "要删除：运算池" + item.pool + " / " + item.name + "（ID:" + item.id + "）\n" +
      "将创建 " + replacements.length + " 条新人群：\n" +
      preview.join("\n") +
      (replacements.length > 20 ? "\n…还有 " + (replacements.length - 20) + " 条" : "");
    setHidden(summary, false);
    setHidden(box.querySelector(".qc-yuntu-confirm-row"), false);
  }

  async function onStart() {
    const box = panel();
    const errorNode = box.querySelector(".qc-yuntu-error");
    errorNode.textContent = "";
    if (!pendingDraft) {
      errorNode.textContent = "请先点「检查清单」。";
      return;
    }
    const existing = await getJob();
    if (existing) {
      errorNode.textContent = "已有任务，请先继续或重新开启。";
      return;
    }
    const created = core.createJob(pendingDraft);
    if (!created.ok) {
      errorNode.textContent = created.errors.join("\n");
      return;
    }
    await setJob(created.job);
    setToken(created.job.id);
    pendingDraft = null;
    formRendered = false;
    syncPanel(created.job);
    await tick();
  }

  async function onContinue() {
    const job = await getJob();
    if (!job || job.status !== "stopped") return;
    const resumed = core.resumeJob(job);
    await setJob(resumed);
    setToken(resumed.id);
    pendingDraft = null;
    formRendered = false;
    if (isCreatePage()) {
      location.href = listUrl();
      return;
    }
    if (isListPage()) {
      await reopenSourceCreate(resumed.sourceId, resumed.id);
    }
  }

  async function onRestart() {
    await clearJob();
    clearToken();
    pendingDraft = null;
    formRendered = false;
    const box = panel();
    if (box) {
      box.querySelector(".qc-yuntu-error").textContent = "";
      setHidden(box.querySelector(".qc-yuntu-summary"), true);
      setHidden(box.querySelector(".qc-yuntu-confirm-row"), true);
    }
    syncPanel(null);
    if (isCreatePage()) {
      if (!panelVisible()) await openPanel();
    }
  }

  function createSearchInput() {
    return Array.from(document.querySelectorAll('input[placeholder="搜索人群名称/ID"]')).find(visible) || null;
  }

  function listSearchInput() {
    return Array.from(document.querySelectorAll('input[placeholder="请输入人群名称/ID进行搜索"]')).find(visible) || null;
  }

  async function ensureAudienceTab() {
    if (createSearchInput()) return true;
    let tabs = Array.from(document.querySelectorAll(".yuntu_analysis-tab-bar-item-label")).filter(
      (node) => visible(node) && textOf(node) === "已有人群"
    );
    if (!tabs.length) {
      tabs = Array.from(document.querySelectorAll("span, div")).filter(
        (node) =>
          visible(node) &&
          textOf(node) === "已有人群" &&
          !node.closest(".poolCard-kIRw_M, .tagItem-Rx4b9b")
      );
    }
    if (!tabs.length) return false;
    clickElement(tabs[0]);
    return Boolean(await waitFor(() => createSearchInput(), 5000, 150));
  }

  async function searchCreateAudience(query) {
    const q = normalizeText(query);
    if (!q) return { ok: false, reason: "人群包名称为空。" };
    if (!(await ensureAudienceTab())) return { ok: false, reason: "找不到「已有人群」页签或搜索框。" };
    const input = createSearchInput();
    if (!input) return { ok: false, reason: "找不到人群搜索框。" };
    setInputValue(input, q);
    const searchWrap =
      input.closest("label") &&
      input.closest("label").parentElement &&
      input.closest("label").parentElement.parentElement;
    const searchButton =
      (searchWrap && Array.from(searchWrap.querySelectorAll('[class*="searchBtn"]')).find(visible)) ||
      Array.from(document.querySelectorAll('[class*="searchBtn"]')).find(visible);
    if (searchButton) clickElement(searchButton);
    for (let i = 0; i < 30; i += 1) {
      await sleep(100);
      const rows = Array.from(document.querySelectorAll("tbody tr.yuntu_analysis-Table-Row")).filter(visible);
      const exact = [];
      rows.forEach((row) => {
        const cells = Array.from(row.querySelectorAll("td"));
        if (cells.length < 2) return;
        const name = normalizeText(textOf(cells[0]));
        const id = normalizeText(textOf(cells[1]));
        if (!name || !id) return;
        if (name === q || id === q) exact.push({ row: row, name: name, id: id });
      });
      if (!exact.length) continue;
      const byId = exact.filter((entry) => entry.id === q);
      if (exact.length === 1 || byId.length === 1) {
        const chosen = byId.length === 1 ? byId[0] : exact[0];
        return { ok: true, row: chosen.row, name: chosen.name, id: chosen.id };
      }
      return { ok: false, reason: "搜索到多条同名人群，请改用人群ID。" };
    }
    return { ok: false, reason: "在「已有人群」里找不到名称或ID完全一致的「" + q + "」。" };
  }

  async function removePoolItem(item) {
    const node = item.node;
    const del = node.querySelector(".i-icon-delete") || node.querySelector('[class*="delete"]');
    if (!del) return { ok: false, reason: "找不到要删除人群旁边的删除按钮。" };
    clickElement(del);
    const gone = await waitFor(
      () => !readPoolItems().some((entry) => entry.id === item.id && entry.pool === item.pool),
      5000,
      150
    );
    if (!gone) return { ok: false, reason: "点了删除后，运算池里还留着旧人群包。" };
    return { ok: true };
  }

  async function openAddMenuAndChoosePool(row, pool, id) {
    const addBtn = row.querySelector(".addBtn-LHrNFs");
    if (!addBtn) return { ok: false, reason: "找不到目标人群包这一行的「添加」按钮。" };
    const trigger = addBtn.closest(".yuntu_analysis-popper-trigger-hover") || addBtn.parentElement || addBtn;
    trigger.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    trigger.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    let option = null;
    for (let i = 0; i < 20; i += 1) {
      await sleep(100);
      option =
        Array.from(document.querySelectorAll(".poolSelectOption-hdPWnT"))
          .filter(visible)
          .find((node) => textOf(node) === "添加到运算池" + pool) || null;
      if (option) break;
    }
    if (!option) return { ok: false, reason: "没有出现「添加到运算池" + pool + "」的选项。" };
    clickElement(option);
    const appeared = await waitFor(
      () => readPoolItems().some((entry) => entry.pool === pool && entry.id === id),
      5000,
      150
    );
    if (!appeared) return { ok: false, reason: "点了添加后，运算池" + pool + "里没有出现目标人群包。" };
    return { ok: true };
  }

  async function openCreateDialog(name) {
    const button = await waitFor(
      () => Array.from(document.querySelectorAll("button")).find((node) => visible(node) && textOf(node) === "创建人群"),
      10000,
      200
    );
    if (!button) return { ok: false, reason: "找不到「创建人群」按钮。" };
    clickElement(button);
    const modal = await waitFor(
      () =>
        Array.from(document.querySelectorAll(".packet-modal")).find(
          (node) =>
            visible(node) &&
            Array.from(node.querySelectorAll("input")).some((input) => (input.placeholder || "").indexOf("请输入人群名称") === 0)
        ),
      5000,
      150
    );
    if (!modal) return { ok: false, reason: "创建人群弹窗没有出现。" };
    const input = Array.from(modal.querySelectorAll("input")).find(
      (node) => (node.placeholder || "").indexOf("请输入人群名称") === 0
    );
    if (!input) return { ok: false, reason: "弹窗里找不到人群名称输入框。" };
    setInputValue(input, name);
    return { ok: true, modal: modal };
  }

  function clickModalConfirm(modal) {
    const button = Array.from(modal.querySelectorAll("button")).find((node) => visible(node) && textOf(node) === "确定");
    if (!button) return { ok: false, reason: "弹窗里找不到「确定」按钮。" };
    clickElement(button);
    return { ok: true };
  }

  function findCreationError() {
    const nodes = Array.from(document.querySelectorAll("span, div, p")).filter(
      (node) => visible(node) && node.children.length === 0 && !node.closest("#qc-yuntu-panel")
    );
    for (const node of nodes) {
      const text = normalizeText(node.textContent);
      if (!text) continue;
      if (/失败|请先添加标签|不能为空|不能超过|已存在/.test(text)) return text;
    }
    return "";
  }

  async function waitForCreateTemplate(job) {
    for (let i = 0; i < 80; i += 1) {
      if (isCreatePage()) {
        const containers = document.querySelectorAll(".poolContainer-NceGa9");
        if (containers.length) {
          const item = findPoolItem(job.remove.id, job.remove.name);
          if (item) return item;
        }
      }
      await sleep(250);
    }
    return null;
  }

  async function resolveReplacement(job) {
    const query = job.replacements[job.index];
    const found = await searchCreateAudience(query);
    if (!found.ok) return found;
    return { ok: true, name: found.name, id: found.id, input: query };
  }

  async function stopJobById(jobId, reason) {
    const job = await getJob();
    if (!job || job.id !== jobId) return;
    await setJob(core.stopJob(job, reason));
  }

  async function processJobOnCreate(job) {
    const jobId = job.id;
    if (job.inFlight) {
      await stopJobById(jobId, "上一次创建结果还没确认，请先到人群列表确认有没有重复，再点继续。");
      return;
    }
    const templateItem = await waitForCreateTemplate(job);
    if (!templateItem) {
      await stopJobById(jobId, "新建人群页还没有加载出运算池，或找不到要替换的已有人群「" + job.remove.name + "」。");
      return;
    }
    let current = job.current;
    if (!current || !current.id) {
      const resolved = await resolveReplacement(job);
      if (!resolved.ok) {
        await stopJobById(jobId, resolved.reason);
        return;
      }
      const audienceName = core.uniqueAudienceName(resolved.name, job.usedNames || [], MAX_NAME_LEN);
      current = { input: job.replacements[job.index], name: resolved.name, id: resolved.id, audienceName: audienceName };
      job = Object.assign({}, job, { current: current });
      await setJob(job);
    }

    const pre = await searchCreateAudience(current.id);
    if (!pre.ok) {
      await stopJobById(jobId, pre.reason);
      return;
    }
    const itemNow = findPoolItem(job.remove.id, job.remove.name);
    if (!itemNow) {
      await stopJobById(jobId, "运算池里找不到要替换掉的已有人群「" + job.remove.name + "」。");
      return;
    }
    const removed = await removePoolItem(itemNow);
    if (!removed.ok) {
      await stopJobById(jobId, removed.reason);
      return;
    }
    const found = await searchCreateAudience(current.id);
    if (!found.ok) {
      await stopJobById(jobId, found.reason);
      return;
    }
    const added = await openAddMenuAndChoosePool(found.row, itemNow.pool, current.id);
    if (!added.ok) {
      await stopJobById(jobId, added.reason);
      return;
    }
    const opened = await openCreateDialog(current.audienceName);
    if (!opened.ok) {
      await stopJobById(jobId, opened.reason);
      return;
    }

    let latest = await getJob();
    if (!latest || latest.id !== jobId) return;
    latest = Object.assign({}, latest, { inFlight: true, inFlightIndex: latest.index, current: current });
    await setJob(latest);
    setToken(jobId);

    const clicked = clickModalConfirm(opened.modal);
    if (!clicked.ok) {
      await stopJobById(jobId, clicked.reason);
      return;
    }

    for (let i = 0; i < 120; i += 1) {
      await sleep(250);
      if (!isCreatePage()) return;
      if (i >= 2) {
        const error = findCreationError();
        if (error) {
          await stopJobById(jobId, error);
          return;
        }
      }
    }
    await stopJobById(jobId, "创建请求超时，结果未确认，请先到人群列表确认有没有重复，再决定是否继续。");
  }

  async function handleCreateRoute(job) {
    if (!job || job.status !== "running") return;
    if (getToken() !== job.id) return;
    if (job.inFlight) {
      await stopJobById(job.id, "上一次创建结果还没确认，请先到人群列表确认有没有重复，再点继续。");
      return;
    }
    await processJobOnCreate(job);
  }

  async function reopenSourceCreate(sourceId, jobId) {
    const input = await waitFor(
      () => {
        const field = listSearchInput();
        if (!field) return null;
        const rows = document.querySelectorAll("tbody tr.yuntu_analysis-Table-Row");
        return rows.length ? field : null;
      },
      15000,
      200
    );
    if (!input) {
      await stopJobById(jobId, "打开人群列表后找不到搜索框，暂时不能继续打开源人群的复制页。");
      return false;
    }
    setInputValue(input, sourceId);
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
    input.dispatchEvent(
      new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })
    );
    let row = null;
    for (let i = 0; i < 40; i += 1) {
      await sleep(150);
      row =
        Array.from(document.querySelectorAll("tbody tr.yuntu_analysis-Table-Row"))
          .filter(visible)
          .find((entry) => {
            const cells = Array.from(entry.querySelectorAll("td"));
            return cells.length >= 2 && normalizeText(textOf(cells[1])) === normalizeText(sourceId);
          }) || null;
      if (row) break;
    }
    if (!row) {
      await stopJobById(jobId, "在人群列表里找不到源人群（ID:" + sourceId + "），无法继续。");
      return false;
    }
    const copyOperation = Array.from(row.querySelectorAll(".operationItem-TmPbxI")).find(
      (node) => /复制/.test(textOf(node)) || /复制/.test(node.getAttribute("data-log-label") || "")
    );
    if (!copyOperation) {
      await stopJobById(jobId, "源人群这一行找不到「复制」操作，无法继续。");
      return false;
    }
    clickElement(copyOperation);
    for (let i = 0; i < 60; i += 1) {
      await sleep(150);
      if (isCreatePage()) return true;
    }
    await stopJobById(jobId, "点了「复制」后没有打开新建人群页，请手动点一次复制后再继续。");
    return false;
  }

  async function handleListRoute(job) {
    if (!job || job.status !== "running") return;
    if (getToken() !== job.id) return;
    if (job.inFlight) {
      const next = core.advanceJob(job, job.current && job.current.audienceName);
      await setJob(next);
      syncPanel(next);
      if (next.status === "done") return;
      await sleep(300);
      await reopenSourceCreate(next.sourceId, next.id);
      return;
    }
    await reopenSourceCreate(job.sourceId, job.id);
  }

  async function tick() {
    if (working) return;
    working = true;
    try {
      const job = await getJob();
      syncPanel(job);
      const route = location.pathname;
      if (route !== lastRoute) {
        lastRoute = route;
        if (job && isAudiencePage() && !panelVisible()) {
          await openPanel();
        }
      }
      if (isCreatePage()) await handleCreateRoute(job);
      else if (isListPage()) await handleListRoute(job);
    } catch (error) {
      const job = await getJob();
      if (job && job.status === "running") {
        await setJob(core.stopJob(job, "执行时出错：" + (error && error.message ? error.message : "未知错误")));
      }
      syncPanel(await getJob());
    } finally {
      working = false;
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[JOB_KEY]) return;
    syncPanel(changes[JOB_KEY].newValue || null);
  });

  window.addEventListener("popstate", () => {
    tick().catch(() => {});
  });

  tick().catch(() => {});
  setInterval(() => {
    tick().catch(() => {});
  }, 700);
})();
