const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../lib/core.js");

test("新人群名称超过 30 字时截断，重名时加序号", () => {
  const long = "【排除】基础+中老年U兴趣-创意_特效类-复制-复制";
  const first = core.uniqueAudienceName(long, [], 30);
  assert.ok(first.length <= 30);
  const second = core.uniqueAudienceName(long, [first], 30);
  assert.notEqual(second, first);
  assert.ok(second.length <= 30);
  assert.match(second, /-2$/);
});

test("创建任务：必须勾选源人群，并填写旧包和新包", () => {
  const bad = core.createJob({ sources: [], oldRaw: "", newRaw: "" });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 3);
  const created = core.createJob({
    sources: [{ name: "源A", id: "1" }, { name: "源B", id: "2" }],
    oldRaw: "旧包",
    newRaw: "新包",
  });
  assert.equal(created.ok, true);
  assert.equal(created.job.status, "running");
  assert.equal(created.job.sourceIndex, 0);
  assert.equal(created.job.sources.length, 2);
});

test("成功一条源人群后推进；最后一条完成后标记 done", () => {
  let job = core.createJob({
    sources: [{ name: "源A", id: "1" }, { name: "源B", id: "2" }],
    oldRaw: "旧包",
    newRaw: "新包",
  }).job;
  job = Object.assign({}, job, { inFlight: true, inFlightIndex: 0, current: { audienceName: "新包" } });
  job = core.advanceJob(job, "新包");
  assert.equal(job.status, "running");
  assert.equal(job.sourceIndex, 1);
  assert.equal(job.completed, 1);
  assert.deepEqual(job.usedNames, ["新包"]);
  assert.equal(job.inFlight, false);
  job = Object.assign({}, job, { inFlight: true, inFlightIndex: 1, current: { audienceName: "新包-2" } });
  job = core.advanceJob(job, "新包-2");
  assert.equal(job.status, "done");
  assert.equal(job.sourceIndex, 2);
  assert.equal(job.completed, 2);
});

test("停止后可以继续，原因和 inFlight 会清掉", () => {
  let job = core.createJob({
    sources: [{ name: "源A", id: "1" }],
    oldRaw: "旧包",
    newRaw: "新包",
  }).job;
  job = core.stopJob(job, "找不到人群");
  assert.equal(job.status, "stopped");
  assert.match(core.progressText(job), /找不到人群/);
  job = core.resumeJob(job);
  assert.equal(job.status, "running");
  assert.equal(job.inFlight, false);
  assert.equal(job.reason, "");
});
