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

test("创建草稿：必须勾选源人群", () => {
  const bad = core.createDraft([]);
  assert.equal(bad.ok, false);
  const created = core.createDraft([
    { name: "源A", id: "1" },
    { name: "源B", id: "2" },
  ]);
  assert.equal(created.ok, true);
  assert.equal(created.job.status, "configuring");
  assert.equal(created.job.version, 2);
  assert.equal(created.job.sources.length, 2);
});

test("配置运算池规则：每个池删一个旧包、换一个新包", () => {
  const draft = core.createDraft([{ name: "源A", id: "1" }]).job;
  const bad = core.startJob(draft, []);
  assert.equal(bad.ok, false);
  const partial = core.startJob(draft, [{ pool: 1, oldName: "旧包", oldId: "10", newRaw: "" }]);
  assert.equal(partial.ok, false);
  const started = core.startJob(draft, [
    { pool: 1, oldName: "旧包1", oldId: "10", newRaw: "新包1" },
    { pool: 2, oldName: "旧包2", oldId: "20", newRaw: "新包2" },
  ]);
  assert.equal(started.ok, true);
  assert.equal(started.job.status, "running");
  assert.equal(started.job.rules.length, 2);
  assert.equal(started.job.rules[0].pool, 1);
});

test("成功一条源人群后推进；最后一条完成后标记 done", () => {
  let job = core.createDraft([
    { name: "源A", id: "1" },
    { name: "源B", id: "2" },
  ]).job;
  job = core.startJob(job, [{ pool: 1, oldName: "旧包", oldId: "10", newRaw: "新包" }]).job;
  job = Object.assign({}, job, { inFlight: true, inFlightIndex: 0, current: { audienceName: "新包" } });
  job = core.advanceJob(job, "新包");
  assert.equal(job.status, "running");
  assert.equal(job.sourceIndex, 1);
  assert.equal(job.completed, 1);
  job = Object.assign({}, job, { inFlight: true, inFlightIndex: 1, current: { audienceName: "新包-2" } });
  job = core.advanceJob(job, "新包-2");
  assert.equal(job.status, "done");
  assert.equal(job.sourceIndex, 2);
  assert.equal(job.completed, 2);
});

test("停止后可以继续；未配置完的草稿继续会回到配置状态", () => {
  const draft = core.createDraft([{ name: "源A", id: "1" }]).job;
  const stoppedDraft = core.stopJob(draft, "打不开模板");
  assert.equal(stoppedDraft.status, "stopped");
  assert.match(core.progressText(stoppedDraft), /打不开模板/);
  assert.equal(core.resumeJob(stoppedDraft).status, "configuring");
  let job = core.startJob(draft, [{ pool: 1, oldName: "旧包", oldId: "10", newRaw: "新包" }]).job;
  job = core.stopJob(job, "找不到人群");
  assert.equal(core.resumeJob(job).status, "running");
  assert.equal(core.resumeJob(job).inFlight, false);
  assert.equal(core.resumeJob(job).reason, "");
});
