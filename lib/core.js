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

  function createJob(draft) {
    const errors = [];
    const sources = (draft && Array.isArray(draft.sources) ? draft.sources : [])
      .map((source) => ({
        name: normalizeText(source && source.name),
        id: normalizeText(source && source.id),
      }))
      .filter((source) => source.id);
    const oldRaw = normalizeText(draft && draft.oldRaw);
    const newRaw = normalizeText(draft && draft.newRaw);
    if (!sources.length) errors.push("请先在人群列表勾选要复制的源人群（当前页）。");
    if (!oldRaw) errors.push("请填写要删除的旧人群包名称或ID。");
    if (!newRaw) errors.push("请填写换进去的新人群包名称或ID。");
    if (errors.length) return { ok: false, errors };
    const now = Date.now();
    return {
      ok: true,
      job: {
        version: 1,
        id: "yab-" + now + "-" + Math.random().toString(36).slice(2, 8),
        sources: sources,
        sourceIndex: 0,
        completed: 0,
        oldRaw: oldRaw,
        newRaw: newRaw,
        resolvedOld: null,
        resolvedNew: null,
        current: null,
        usedNames: [],
        status: "running",
        inFlight: false,
        inFlightIndex: null,
        reason: "",
        createdAt: now,
        updatedAt: now,
      },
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
    return Object.assign({}, job, {
      status: "running",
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
    createJob,
    stopJob,
    resumeJob,
    advanceJob,
    progressText,
  };

  root.YuntuAudienceBatchCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
