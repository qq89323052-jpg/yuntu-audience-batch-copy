const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../lib/core.js");

test("解析换进去的人群包：去空行、去重", () => {
  assert.deepEqual(core.parseReplacements("甲\n 乙 \n甲\n\n丙"), ["甲", "乙", "丙"]);
});

test("新人群名称超过 30 字时截断，重名时加序号", () => {
  const long = "【排除】基础+中老年U兴趣-创意_特效类-复制-复制";
  const first = core.uniqueAudienceName(long, [], 30);
  assert.ok(first.length <= 30);
  const second = core.uniqueAudienceName(long, [first], 30);
  assert.notEqual(second, first);
  assert.ok(second.length <= 30);
  assert.match(second, /-2$/);
});

test("创建任务：必须选要删的人群、至少一条替换人群", () => {
  const bad = core.createJob({ sourceId: "1", remove: null, replacements: [] });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 2);
  const created = core.createJob({
    sourceId: "1",
    remove: { name: "旧人群", id: "11", pool: 1 },
    replacements: ["新人A", "新人B"],
  });
  assert.equal(created.ok, true);
  assert.equal(created.job.status, "running");
  assert.equal(created.job.index, 0);
});

test("成功一条后推进；最后一条完成后标记 done", () => {
  let job = core.createJob({
    sourceId: "1",
    remove: { name: "旧人群", id: "11", pool: 2 },
    replacements: ["新人A", "新人B"],
  }).job;
  job = Object.assign({}, job, { inFlight: true, inFlightIndex: 0, current: { audienceName: "新人A" } });
  job = core.advanceJob(job, "新人A");
  assert.equal(job.status, "running");
  assert.equal(job.index, 1);
  assert.equal(job.completed, 1);
  assert.deepEqual(job.usedNames, ["新人A"]);
  assert.equal(job.inFlight, false);
  job = Object.assign({}, job, { inFlight: true, inFlightIndex: 1, current: { audienceName: "新人B" } });
  job = core.advanceJob(job, "新人B");
  assert.equal(job.status, "done");
  assert.equal(job.index, 2);
  assert.equal(job.completed, 2);
});

test("停止后可以继续，原因和 inFlight 会清掉", () => {
  let job = core.createJob({
    sourceId: "1",
    remove: { name: "旧人群", id: "11", pool: 1 },
    replacements: ["新人A"],
  }).job;
  job = core.stopJob(job, "找不到人群");
  assert.equal(job.status, "stopped");
  assert.match(core.progressText(job), /找不到人群/);
  job = core.resumeJob(job);
  assert.equal(job.status, "running");
  assert.equal(job.inFlight, false);
  assert.equal(job.reason, "");
});
