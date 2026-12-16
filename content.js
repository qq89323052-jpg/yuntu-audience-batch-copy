(function () {
  "use strict";

  const core = globalThis.YuntuAudienceBatchCore;
  if (!core) return;
  if (window.__qcYuntuBatchLoaded) return;
  window.__qcYuntuBatchLoaded = true;

  const JOB_KEY = "yuntuAudienceBatchJob";
  const TOKEN_KEY = "yuntuAudienceBatchToken";
  const HIDDEN_KEY = "yuntuAudienceBatchHidden";
  const MAX_NAME_LEN = 30;

  let working = false;
  let lastRoute = "";
  let selectedSources = new Map();
  let renderedConfigKey = "";
  let openingTemplate = false;
  let batchHidden = false;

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
      chrome.storage.local.get([JOB_KEY], (result) => {
        const job = result ? result[JOB_KEY] || null : null;
        if (job && (job.version !== 2 || !Array.isArray(job.sources))) {
          chrome.storage.local.remove([JOB_KEY], () => resolve(null));
          return;
        }
        resolve(job);
      });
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

  function getHiddenFlag() {
    return new Promise((resolve) => {
      chrome.storage.local.get([HIDDEN_KEY], (result) => resolve(Boolean(result && result[HIDDEN_KEY])));
    });
  }

  function setHiddenFlag(value) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [HIDDEN_KEY]: Boolean(value) }, () => resolve());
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
      "<div class='qc-yuntu-head'>" +
      "<h2>巨量云图人群包批量换包</h2>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-hide'>隐藏</button>" +
      "</div>" +
      "<div class='qc-yuntu-desc'>先在人群列表勾选要复制的源人群（可跨页累计），再读取一个模板的运算池，按每个运算池选择要删掉的旧人群包并填换进去的新人群包。</div>" +
      "<div class='qc-yuntu-list-form'>" +
      "<div class='qc-yuntu-selected-hint'>当前已勾选 0 条源人群。</div>" +
      "<div class='qc-yuntu-note'>勾选会跨页累计；开始批量后会清空记录。用第一个勾选的源人群读取运算池，所有源人群需保持运算池一致。</div>" +
      "<div class='qc-yuntu-actions'>" +
      "<button type='button' class='qc-yuntu-primary qc-yuntu-read-template'>读取模板池</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-close'>关闭</button>" +
      "</div>" +
      "<div class='qc-yuntu-error qc-yuntu-list-error'></div>" +
      "</div>" +
      "<div class='qc-yuntu-config-form qc-yuntu-hidden'>" +
      "<div class='qc-yuntu-config-hint'></div>" +
      "<div class='qc-yuntu-pool-configs'></div>" +
      "<div class='qc-yuntu-note'>每个运算池不选旧包则不改。新人群名称用最先修改的运算池里换进去的人群包名称；多条重名加 -2、-3。</div>" +
      "<div class='qc-yuntu-actions'>" +
      "<button type='button' class='qc-yuntu-primary qc-yuntu-config-start'>确认并开始</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-config-cancel'>取消配置</button>" +
      "</div>" +
      "<div class='qc-yuntu-error qc-yuntu-config-error'></div>" +
      "</div>" +
      "<div class='qc-yuntu-status qc-yuntu-hidden'></div>" +
      "<div class='qc-yuntu-actions qc-yuntu-status-row qc-yuntu-hidden'>" +
      "<button type='button' class='qc-yuntu-primary qc-yuntu-continue'>继续</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-restart'>重新开启</button>" +
      "<button type='button' class='qc-yuntu-secondary qc-yuntu-close-status'>关闭</button>" +
      "</div>";
    document.documentElement.appendChild(box);
    box.querySelector(".qc-yuntu-hide").addEventListener("click", () => {
      onHide().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-read-template").addEventListener("click", () => {
      onReadTemplate().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-close").addEventListener("click", closePanel);
    box.querySelector(".qc-yuntu-config-start").addEventListener("click", () => {
      onConfigStart().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-config-cancel").addEventListener("click", () => {
      onConfigCancel().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-continue").addEventListener("click", () => {
      onContinue().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-restart").addEventListener("click", () => {
      onRestart().catch(reportUiError);
    });
    box.querySelector(".qc-yuntu-close-status").addEventListener("click", closePanel);
    const poolConfigs = box.querySelector(".qc-yuntu-pool-configs");
    poolConfigs.addEventListener("change", (event) => {
      const input = event.target;
      if (input && input.type === "radio") {
        const section = input.closest(".qc-yuntu-pool-config");
        const newInput = section && section.querySelector(".qc-yuntu-pool-new");
        if (newInput) newInput.disabled = !input.value;
      }
      clearPanelErrors();
    });
    poolConfigs.addEventListener("input", clearPanelErrors);
    return box;
  }

  function reportUiError(error) {
    const box = panel();
    if (!box) return;
    const message = error && error.message ? error.message : String(error || "未知错误");
    box.querySelectorAll(".qc-yuntu-error").forEach((node) => {
      node.textContent = message;
    });
  }

  function clearPanelErrors() {
    const box = panel();
    if (!box) return;
    box.querySelectorAll(".qc-yuntu-error").forEach((node) => {
      node.textContent = "";
    });
  }

  function setHidden(node, hidden) {
    if (!node) return;
    if (hidden) node.classList.add("qc-yuntu-hidden");
    else node.classList.remove("qc-yuntu-hidden");
  }

  function showListForm() {
    const box = panel();
    if (!box) return;
    setHidden(box.querySelector(".qc-yuntu-list-form"), false);
    setHidden(box.querySelector(".qc-yuntu-config-form"), true);
    setHidden(box.querySelector(".qc-yuntu-status"), true);
    setHidden(box.querySelector(".qc-yuntu-status-row"), true);
  }

  function showConfigForm(job) {
    const box = panel();
    if (!box) return;
    setHidden(box.querySelector(".qc-yuntu-list-form"), true);
    setHidden(box.querySelector(".qc-yuntu-config-form"), false);
    setHidden(box.querySelector(".qc-yuntu-status"), true);
    setHidden(box.querySelector(".qc-yuntu-status-row"), true);
    const hint = box.querySelector(".qc-yuntu-config-hint");
    if (hint) {
      const sources = job.sources || [];
      const first = sources[0];
      const poolCount = readPoolContainers().length;
      const itemCount = readPoolItems().length;
      hint.textContent =
        "将处理 " + sources.length + " 条源人群；模板运算池来自第一个勾选的源人群（" +
        (first ? first.name || first.id : "") +
        "）；已读取 " +
        poolCount +
        " 个运算池、" +
        itemCount +
        " 个已有人群。";
    }
    renderPoolConfigs(job);
  }

  function renderPoolConfigs(job) {
    const box = panel();
    if (!box) return;
    const container = box.querySelector(".qc-yuntu-pool-configs");
    if (!container) return;
    const poolEntries = readPoolContainers();
    const items = readPoolItems();
    const signature =
      job.id +
      "|" +
      poolEntries.map((entry) => entry.pool).join(",") +
      "|" +
      items.map((item) => item.pool + ":" + item.id + ":" + item.name).join("|");
    if (signature === renderedConfigKey) return;
    renderedConfigKey = signature;
    container.innerHTML = "";
    if (!poolEntries.length && !items.length) {
      container.textContent = "没有读到运算池。请确认当前是「复制」打开的「新建人群」页。";
      return;
    }
    const pools = Array.from(
      new Set(poolEntries.map((entry) => entry.pool).concat(items.map((item) => item.pool)))
    ).sort((a, b) => a - b);
    pools.forEach((pool) => {
      const section = document.createElement("div");
      section.className = "qc-yuntu-pool-config";
      section.setAttribute("data-pool", String(pool));
      const title = document.createElement("div");
      title.className = "qc-yuntu-pool-title";
      title.textContent = "运算池" + pool;
      section.appendChild(title);
      const poolItems = items.filter((item) => item.pool === pool);
      if (!poolItems.length) {
        const empty = document.createElement("div");
        empty.className = "qc-yuntu-note";
        empty.textContent = "这个运算池没有已有人群，无法替换。";
        section.appendChild(empty);
        container.appendChild(section);
        return;
      }
      const options = [{ value: "", label: "不修改此运算池" }].concat(
        poolItems.map((item) => ({
          value: pool + "|" + item.id,
          label: (item.name || "未命名") + "（ID:" + item.id + "）",
        }))
      );
      options.forEach((option, index) => {
        const label = document.createElement("label");
        label.className = "qc-yuntu-pool-option";
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "qc-yuntu-old-" + pool;
        input.value = option.value;
        if (index === 0) input.checked = true;
        const text = document.createElement("span");
        text.textContent = option.label;
        label.appendChild(input);
        label.appendChild(text);
        section.appendChild(label);
      });
      const newLabel = document.createElement("label");
      newLabel.textContent = "换进去的新人群包（名称或ID）";
      const newInput = document.createElement("input");
      newInput.type = "text";
      newInput.className = "qc-yuntu-pool-new";
      newInput.setAttribute("data-pool", String(pool));
      newInput.placeholder = "换进去的人群包名称或ID";
      newInput.disabled = true;
      section.appendChild(newLabel);
      section.appendChild(newInput);
      container.appendChild(section);
    });
  }

  function showStatus(job) {
    const box = panel();
    if (!box) return;
    setHidden(box.querySelector(".qc-yuntu-list-form"), true);
    setHidden(box.querySelector(".qc-yuntu-config-form"), true);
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
    if (batchHidden) {
      button.style.display = "none";
      return;
    }
    if (!isAudiencePage()) {
      button.style.display = "none";
      return;
    }
    if (isCreatePage() && !job) {
      button.style.display = "none";
      return;
    }
    button.style.display = "";
    if (job) button.textContent = "云图批量换包 · " + job.completed + "/" + job.sources.length;
    else button.textContent = "云图批量换包";
  }

  function syncPanel(job) {
    const box = panel();
    updateLaunch(job);
    if (batchHidden) {
      if (box) box.style.display = "none";
      return;
    }
    if (!box) return;
    if (!isAudiencePage()) {
      box.style.display = "none";
      return;
    }
    if (job) {
      if (job.status === "configuring" && isCreatePage()) showConfigForm(job);
      else showStatus(job);
      return;
    }
    if (isListPage()) {
      showListForm();
      updateSelectedHint();
      return;
    }
    box.style.display = "none";
  }

  async function openPanel() {
    if (batchHidden) return;
    ensureLaunch();
    const box = ensurePanel();
    box.style.display = "";
    const job = await getJob();
    if (!job && isListPage()) captureCurrentPageSelection(false);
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

  function readPoolContainers() {
    const byPool = new Map();
    Array.from(document.querySelectorAll(".poolContainer-NceGa9")).forEach((container, index) => {
      const head = container.querySelector(".poolHead-UlxKvi");
      const match = textOf(head).match(/运算池\s*(\d+)/);
      const pool = match ? Number(match[1]) : index + 1;
      if (!byPool.has(pool)) byPool.set(pool, container);
    });
    return Array.from(byPool.entries())
      .map(([pool, container]) => ({ pool: pool, container: container }))
      .sort((a, b) => a.pool - b.pool);
  }

  function readPoolItems() {
    const containers = readPoolContainers();
    const out = [];
    containers.forEach((entry) => {
      const pool = entry.pool;
      const container = entry.container;
      Array.from(container.querySelectorAll(".tagItem-Rx4b9b")).forEach((node) => {
        const parsed = parsePoolItemText(textOf(node));
        if (!parsed.id) return;
        out.push({ pool: pool, name: parsed.name, id: parsed.id, node: node, container: container });
      });
    });
    return out;
  }

  function listRowSource(row) {
    const cells = Array.from(row.querySelectorAll("td"));
    const checkboxIndex = cells.findIndex((cell) => cell.querySelector('input[type="checkbox"]'));
    const nameNode = row.querySelector(".nameEditor-k29St3 .text-TuDGbi");
    let name = normalizeText(nameNode && nameNode.textContent);
    if (!name && checkboxIndex >= 0 && cells[checkboxIndex + 1]) {
      name = normalizeText(cells[checkboxIndex + 1].innerText);
    }
    let id = "";
    if (checkboxIndex >= 0 && cells[checkboxIndex + 2]) id = normalizeText(cells[checkboxIndex + 2].innerText);
    if (!id) {
      const copyOperation = Array.from(row.querySelectorAll(".operationItem-TmPbxI")).find(
        (node) => /复制/.test(textOf(node)) || /复制/.test(node.getAttribute("data-log-label") || "")
      );
      if (copyOperation) id = normalizeText(copyOperation.getAttribute("data-log-value"));
    }
    if (!id) return null;
    return { name: name || "ID:" + id, id: id };
  }

  function captureCurrentPageSelection(removeUnchecked) {
    const rows = Array.from(document.querySelectorAll("tbody tr.yuntu_analysis-Table-Row")).filter(visible);
    rows.forEach((row) => {
      const checkbox = row.querySelector('input[type="checkbox"]');
      if (!checkbox) return;
      const source = listRowSource(row);
      if (!source) return;
      if (checkbox.checked) selectedSources.set(source.id, source);
      else if (removeUnchecked) selectedSources.delete(source.id);
    });
  }

  function readSelectedSources() {
    return Array.from(selectedSources.values());
  }

  function updateSelectedHint() {
    const box = panel();
    if (!box) return;
    const hint = box.querySelector(".qc-yuntu-selected-hint");
    if (!hint) return;
    const sources = readSelectedSources();
    if (!sources.length) {
      hint.textContent = "当前已勾选 0 条源人群。";
      return;
    }
    hint.textContent =
      "当前已勾选 " + sources.length + " 条源人群：" +
      sources.slice(0, 5).map((source) => source.name || source.id).join("、") +
      (sources.length > 5 ? "…" : "");
  }

  async function onReadTemplate() {
    const box = panel();
    const errorNode = box.querySelector(".qc-yuntu-list-error");
    errorNode.textContent = "";
    if (!isListPage()) {
      errorNode.textContent = "请先在人群列表页勾选源人群。";
      return;
    }
    captureCurrentPageSelection(true);
    const sources = readSelectedSources();
    if (!sources.length) {
      errorNode.textContent = "请先在人群列表勾选要复制的源人群（可跨页勾选）。";
      return;
    }
    const existing = await getJob();
    if (existing) {
      errorNode.textContent = "已有任务，请先继续或重新开启。";
      return;
    }
    const created = core.createDraft(sources);
    if (!created.ok) {
      errorNode.textContent = created.errors.join("\n");
      return;
    }
    openingTemplate = true;
    try {
      await setJob(created.job);
      setToken(created.job.id);
      syncPanel(created.job);
      const first = created.job.sources[0];
      await reopenSourceCreate(first.id, created.job.id);
    } finally {
      openingTemplate = false;
    }
  }

  async function onConfigStart() {
    const box = panel();
    const errorNode = box.querySelector(".qc-yuntu-config-error");
    errorNode.textContent = "";
    if (!isCreatePage()) {
      errorNode.textContent = "请打开模板人群的复制页。";
      return;
    }
    const job = await getJob();
    if (!job || job.status !== "configuring") {
      errorNode.textContent = "没有待配置的模板，请从人群列表重新读取。";
      return;
    }
    const poolItems = readPoolItems();
    const sections = Array.from(box.querySelectorAll(".qc-yuntu-pool-config"));
    const rules = [];
    sections.forEach((section) => {
      const pool = Number(section.getAttribute("data-pool"));
      const selected = section.querySelector('input[type="radio"]:checked');
      if (!selected || !selected.value) return;
      const oldId = selected.value.split("|")[1];
      const oldItem = poolItems.find((item) => item.pool === pool && item.id === oldId);
      const newInput = section.querySelector(".qc-yuntu-pool-new");
      const newRaw = normalizeText(newInput && newInput.value);
      if (!oldItem) {
        errorNode.textContent = "运算池" + pool + "里找不到选中的旧人群包，请重新读取模板。";
        return;
      }
      if (!newRaw) {
        errorNode.textContent = "运算池" + pool + "选了旧人群包，请填写换进去的新人群包。";
        return;
      }
      rules.push({ pool: pool, oldName: oldItem.name, oldId: oldItem.id, newRaw: newRaw });
    });
    if (errorNode.textContent) return;
    if (!rules.length) {
      errorNode.textContent = "请至少选择一个要删除的旧人群包，并填写换进去的新人群包。";
      return;
    }
    const started = core.startJob(job, rules);
    if (!started.ok) {
      errorNode.textContent = started.errors.join("\n");
      return;
    }
    await setJob(started.job);
    setToken(started.job.id);
    selectedSources.clear();
    renderedConfigKey = "";
    syncPanel(started.job);
    await tick();
  }

  async function onConfigCancel() {
    await clearJob();
    clearToken();
    renderedConfigKey = "";
    history.back();
    await sleep(500);
    if (isCreatePage()) location.href = listUrl();
  }

  async function onContinue() {
    const job = await getJob();
    if (!job || job.status !== "stopped") return;
    const resumed = core.resumeJob(job);
    await setJob(resumed);
    setToken(resumed.id);
    if (isCreatePage()) {
      location.href = listUrl();
      return;
    }
    if (isListPage()) {
      const source = resumed.sources[resumed.sourceIndex];
      if (!source) return;
      await reopenSourceCreate(source.id, resumed.id);
    }
  }

  async function onRestart() {
    await clearJob();
    clearToken();
    renderedConfigKey = "";
    const box = panel();
    if (box) clearPanelErrors();
    syncPanel(null);
    if (isCreatePage()) {
      location.href = listUrl();
    }
  }

  async function onHide() {
    batchHidden = true;
    const box = panel();
    if (box) box.style.display = "none";
    const button = launchButton();
    if (button) button.style.display = "none";
    await setHiddenFlag(true);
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
    for (let i = 0; i < 80; i += 1) {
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

  async function waitForCreateTemplate() {
    for (let i = 0; i < 80; i += 1) {
      if (isCreatePage()) {
        const containers = document.querySelectorAll(".poolContainer-NceGa9");
        if (containers.length && readPoolItems().length) {
          await sleep(300);
          return true;
        }
      }
      await sleep(250);
    }
    return false;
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
    const source = job.sources[job.sourceIndex];
    if (!source) {
      await stopJobById(jobId, "任务里找不到当前源人群。");
      return;
    }
    if (!(await waitForCreateTemplate())) {
      await stopJobById(jobId, "新建人群页还没有加载出运算池。");
      return;
    }
    const rawRules = Array.isArray(job.rules) ? job.rules : [];
    if (!rawRules.length) {
      await stopJobById(jobId, "没有配置运算池规则。");
      return;
    }
    const resolvedRules = [];
    for (const rule of rawRules) {
      let resolvedNew = rule.resolvedNew;
      if (!resolvedNew || !resolvedNew.id) {
        const found = await searchCreateAudience(rule.newRaw);
        if (!found.ok) {
          await stopJobById(jobId, "运算池" + rule.pool + "的新人群包：" + found.reason);
          return;
        }
        resolvedNew = { name: found.name, id: found.id };
      }
      resolvedRules.push(Object.assign({}, rule, { resolvedNew: resolvedNew }));
    }
    const audienceName = core.uniqueAudienceName(
      resolvedRules[0].resolvedNew.name,
      job.usedNames || [],
      MAX_NAME_LEN
    );
    const current = { sourceId: source.id, sourceName: source.name, audienceName: audienceName };
    job = Object.assign({}, job, { rules: resolvedRules, current: current });
    await setJob(job);

    for (const rule of resolvedRules) {
      const oldItem = readPoolItems().find((item) => item.pool === rule.pool && item.id === rule.oldId);
      if (!oldItem) {
        await stopJobById(
          jobId,
          "运算池" + rule.pool + "里找不到旧人群包「" + rule.oldName + "」。这个源人群的运算池和模板不一致。"
        );
        return;
      }
      const removed = await removePoolItem(oldItem);
      if (!removed.ok) {
        await stopJobById(jobId, removed.reason);
        return;
      }
      const newId = rule.resolvedNew.id;
      const found = await searchCreateAudience(newId);
      if (!found.ok) {
        await stopJobById(jobId, found.reason);
        return;
      }
      const added = await openAddMenuAndChoosePool(found.row, rule.pool, newId);
      if (!added.ok) {
        await stopJobById(jobId, added.reason);
        return;
      }
    }
    await sleep(300);
    const finalItems = readPoolItems();
    for (const rule of resolvedRules) {
      if (finalItems.some((item) => item.pool === rule.pool && item.id === rule.oldId)) {
        await stopJobById(
          jobId,
          "运算池" + rule.pool + "里的旧人群包「" + rule.oldName + "」还在，已停止，未创建新人群。"
        );
        return;
      }
      if (!finalItems.some((item) => item.pool === rule.pool && item.id === rule.resolvedNew.id)) {
        await stopJobById(
          jobId,
          "运算池" + rule.pool + "里没有看到新人群包「" + rule.resolvedNew.name + "」，已停止，未创建新人群。"
        );
        return;
      }
    }
    const opened = await openCreateDialog(audienceName);
    if (!opened.ok) {
      await stopJobById(jobId, opened.reason);
      return;
    }

    let latest = await getJob();
    if (!latest || latest.id !== jobId) return;
    latest = Object.assign({}, latest, { inFlight: true, inFlightIndex: latest.sourceIndex, current: current });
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
            return Array.from(entry.querySelectorAll("td")).some(
              (cell) => normalizeText(textOf(cell)) === normalizeText(sourceId)
            );
          }) || null;
      if (row) break;
    }
    if (!row) {
      await stopJobById(jobId, "在人群列表里找不到源人群（ID:" + sourceId + "），无法继续。");
      return false;
    }
    const trigger =
      row.querySelector(".yuntu_analysis-dropdown-trigger") ||
      row.querySelector(".yuntu_analysis-popper-trigger-hover");
    if (trigger) {
      trigger.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      trigger.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
    }
    let copyOperation = null;
    for (let i = 0; i < 20; i += 1) {
      await sleep(100);
      copyOperation =
        Array.from(document.querySelectorAll(".operationItem-TmPbxI")).find(
          (node) =>
            visible(node) &&
            textOf(node) === "复制" &&
            normalizeText(node.getAttribute("data-log-value")) === normalizeText(sourceId)
        ) || null;
      if (copyOperation) break;
    }
    if (!copyOperation) {
      copyOperation = Array.from(row.querySelectorAll(".operationItem-TmPbxI")).find(
        (node) => /复制/.test(textOf(node)) || /复制/.test(node.getAttribute("data-log-label") || "")
      );
    }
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
    if (!job) return;
    if (getToken() !== job.id) return;
    if (job.status === "configuring") {
      if (openingTemplate) return;
      const first = job.sources[0];
      if (first) await reopenSourceCreate(first.id, job.id);
      return;
    }
    if (job.status !== "running") return;
    if (job.inFlight) {
      const next = core.advanceJob(job, job.current && job.current.audienceName);
      await setJob(next);
      syncPanel(next);
      if (next.status === "done") return;
      await sleep(300);
      const source = next.sources[next.sourceIndex];
      if (source) await reopenSourceCreate(source.id, next.id);
      return;
    }
    const source = job.sources[job.sourceIndex];
    if (source) await reopenSourceCreate(source.id, job.id);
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
        if (isListPage() && !job) {
          captureCurrentPageSelection(false);
          updateSelectedHint();
        }
        if (job && isAudiencePage() && !panelVisible() && !batchHidden) {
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
    if (area !== "local") return;
    if (changes[HIDDEN_KEY]) {
      batchHidden = Boolean(changes[HIDDEN_KEY].newValue);
      if (batchHidden) {
        const box = panel();
        if (box) box.style.display = "none";
        const button = launchButton();
        if (button) button.style.display = "none";
      } else {
        getJob()
          .then((job) => {
            if (job && isAudiencePage()) return openPanel();
            syncPanel(job);
            return null;
          })
          .catch(reportUiError);
      }
    }
    if (changes[JOB_KEY]) {
      syncPanel(changes[JOB_KEY].newValue || null);
    }
  });

  document.addEventListener(
    "change",
    (event) => {
      if (!isListPage()) return;
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.type !== "checkbox") return;
      if (target.closest("#qc-yuntu-panel")) return;
      const row = target.closest("tbody tr.yuntu_analysis-Table-Row");
      const table = target.closest("table");
      if (!row && !(table && table.querySelector("tbody tr.yuntu_analysis-Table-Row"))) return;
      const run = () => {
        captureCurrentPageSelection(true);
        updateSelectedHint();
      };
      setTimeout(run, 120);
      setTimeout(run, 400);
      clearPanelErrors();
    },
    true
  );

  window.addEventListener("popstate", () => {
    tick().catch(() => {});
  });

  getHiddenFlag().then((value) => {
    batchHidden = value;
    tick().catch(() => {});
    setInterval(() => {
      tick().catch(() => {});
    }, 700);
  });
})();
