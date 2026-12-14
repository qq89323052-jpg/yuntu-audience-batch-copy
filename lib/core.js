(function (root) {
  "use strict";

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function truncateName(name, max) {
    const value = normalizeText(name);
    const limit = max || 30;
    return value.length > limit ? value.slice(0, limit) : value;
  }

  function uniqueAudienceName(name, used, max) {
    const limit = max || 30;
    const base = truncateName(name, limit);
    const usedSet = new Set(used || []);
    if (!usedSet.has(base)) return base;
    for (let i = 2; i < 1000; i += 1) {
      const suffix = "-" + i;
      const candidate = truncateName(name, Math.max(1, limit - suffix.length)) + suffix;
      if (!usedSet.has(candidate)) return candidate;
    }
    return base;
  }

  function normalizeSources(sources) {
    return (Array.isArray(sources) ? sources : [])
      .map((source) => ({
        name: normalizeText(source && source.name),
        id: normalizeText(source && source.id),
      }))
      .filter((source) => source.id);
  }

  function createDraft(sources) {
    const errors = [];
    const normalized = normalizeSources(sources);
    if (!normalized.length) errors.push("请先在人群列表勾选要复制的源人群。");
    if (errors.length) return { ok: false, errors };
    const now = Date.now();
    return {
      ok: true,
      job: {
        version: 2,
        id: "yab-" + now + "-" + Math.random().toString(36).slice(2, 8),
        sources: normalized,
        sourceIndex: 0,
        completed: 0,
        rules: [],
        usedNames: [],
        status: "configuring",
        inFlight: false,
        inFlightIndex: null,
        current: null,
        reason: "",
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  function startJob(job, rules) {
    const errors = [];
    const normalizedRules = (Array.isArray(rules) ? rules : [])
      .map((rule) => ({
        pool: Number(rule && rule.pool) || 0,
        oldName: normalizeText(rule && rule.oldName),
        oldId: normalizeText(rule && rule.oldId),
        newRaw: normalizeText(rule && rule.newRaw),
        resolvedNew: rule && rule.resolvedNew ? rule.resolvedNew : null,
      }))
      .filter((rule) => rule.pool && rule.oldId && rule.newRaw);
    if (!normalizedRules.length) {
      errors.push("请至少选择一个要删除的旧人群包，并填好换进去的新人群包。");
    }
    (Array.isArray(rules) ? rules : []).forEach((rule) => {
      if (!rule) return;
      const pool = Number(rule.pool) || 0;
      const oldId = normalizeText(rule.oldId);
      const newRaw = normalizeText(rule.newRaw);
      if (oldId && !newRaw) errors.push("运算池" + pool + "选了要删除的旧人群包，但没有填换进去的新人群包。");
      if (!oldId && newRaw) errors.push("运算池" + pool + "填了新人群包，但没有选要删除的旧人群包。");
    });
    if (errors.length) return { ok: false, errors };
    return {
      ok: true,
      job: Object.assign({}, job, {
        rules: normalizedRules,
        sourceIndex: 0,
        completed: 0,
        usedNames: [],
        status: "running",
        inFlight: false,
        inFlightIndex: null,
        current: null,
        reason: "",
        updatedAt: Date.now(),
      }),
    };
  }

  function stopJob(job, reason) {
    return Object.assign({}, job, {
      status: "stopped",
      inFlight: false,
      inFlightIndex: null,
      reason: normalizeText(reason) || "已停止。",
      updatedAt: Date.now(),
    });
  }

  function resumeJob(job) {
    const hasRules = Array.isArray(job.rules) && job.rules.length > 0;
    return Object.assign({}, job, {
      status: hasRules ? "running" : "configuring",
      inFlight: false,
      inFlightIndex: null,
      reason: "",
      updatedAt: Date.now(),
    });
  }

  function advanceJob(job, createdName) {
    const usedNames = (job.usedNames || []).slice();
    const name = normalizeText(createdName);
    if (name && usedNames.indexOf(name) === -1) usedNames.push(name);
    const total = job.sources.length;
    const index = Number(job.sourceIndex || 0) + 1;
    const done = index >= total;
    return Object.assign({}, job, {
      sourceIndex: done ? total : index,
      completed: Number(job.completed || 0) + 1,
      status: done ? "done" : "running",
      inFlight: false,
      inFlightIndex: null,
      current: null,
      usedNames: usedNames,
      reason: done ? "" : job.reason || "",
      updatedAt: Date.now(),
    });
  }

  function progressText(job) {
    if (!job) return "";
    const total = job.sources.length;
    const current = Math.min(Number(job.sourceIndex || 0) + 1, total);
    const source = job.sources[job.sourceIndex] || {};
    const label = source.name || source.id || "";
    if (job.status === "configuring" && (!Array.isArray(job.rules) || !job.rules.length)) {
      return "正在读取模板运算池；请在新建页选好每个运算池要删除和换进去的人群包，再点「确认并开始」。";
    }
    if (job.status === "done") return "已完成 " + job.completed + "/" + total + " 条源人群的复制换包。";
    if (job.status === "stopped") {
      return (
        "已停止。做到第 " + current + " 条源人群（" + label + "），已完成 " +
        job.completed + " 条，共 " + total + " 条。原因：" + (job.reason || "未知原因")
      );
    }
    if (job.inFlight) return "正在创建第 " + current + " 条源人群（" + label + "）的新人群…";
    return "准备处理第 " + current + " 条源人群（" + label + "），已完成 " + job.completed + " 条，共 " + total + " 条。";
  }

  const api = {
    normalizeText,
    truncateName,
    uniqueAudienceName,
    createDraft,
    startJob,
    stopJob,
    resumeJob,
    advanceJob,
    progressText,
  };

  root.YuntuAudienceBatchCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
