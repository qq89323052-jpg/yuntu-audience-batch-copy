(function (root) {
  "use strict";

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function parseReplacements(text) {
    const seen = new Set();
    const out = [];
    String(text || "")
      .split(/[\r\n]+/)
      .forEach((line) => {
        const value = normalizeText(line);
        if (!value || seen.has(value)) return;
        seen.add(value);
        out.push(value);
      });
    return out;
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
    const remove = draft && draft.remove;
    const replacements =
      draft && Array.isArray(draft.replacements) ? draft.replacements.map(normalizeText).filter(Boolean) : [];
    if (!draft || !normalizeText(draft.sourceId)) {
      errors.push("找不到源人群 ID，请从人群列表点「复制」打开新建页。");
    }
    if (!remove || !normalizeText(remove.id)) errors.push("请选择要替换掉的已有人群。");
    if (!replacements.length) errors.push("请至少填写一个要换进去的人群包。");
    if (errors.length) return { ok: false, errors };
    const now = Date.now();
    return {
      ok: true,
      job: {
        version: 1,
        id: "yab-" + now + "-" + Math.random().toString(36).slice(2, 8),
        sourceId: normalizeText(draft.sourceId),
        remove: {
          name: normalizeText(remove.name),
          id: normalizeText(remove.id),
          pool: Number(remove.pool) || 1,
        },
        replacements: replacements,
        index: 0,
        completed: 0,
        status: "running",
        inFlight: false,
        inFlightIndex: null,
        current: null,
        usedNames: [],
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
    const total = job.replacements.length;
    const index = Number(job.index || 0) + 1;
    const done = index >= total;
    return Object.assign({}, job, {
      index: done ? total : index,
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
    const total = job.replacements.length;
    const current = Math.min(job.index + 1, total);
    const raw = job.current && job.current.input ? job.current.input : job.replacements[job.index] || "";
    if (job.status === "done") return "已完成 " + job.completed + "/" + total + " 条新人群。";
    if (job.status === "stopped") {
      return (
        "已停止。做到第 " + current + " 条（" + raw + "），已完成 " +
        job.completed + " 条，共 " + total + " 条。原因：" + (job.reason || "未知原因")
      );
    }
    if (job.inFlight) return "正在创建第 " + current + " 条（" + raw + "）…";
    return "准备处理第 " + current + " 条（" + raw + "），已完成 " + job.completed + " 条，共 " + total + " 条。";
  }

  const api = {
    normalizeText,
    parseReplacements,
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
