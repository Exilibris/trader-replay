import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { honestQuestion, moments } from "../demo/market.ts";
import type { Job } from "../demo/worker.ts";
import { describe, replay } from "../src/replay.ts";

const root = mkdtempSync(join(tmpdir(), "trader-replay-test-"));
after(() => rmSync(root, { recursive: true }));
const WORKER = fileURLToPath(new URL("../demo/worker.ts", import.meta.url));

/** Starts a replay in its own process. Rejects if it fails or is killed. */
const work = (job: Job) => promisify(execFile)(process.execPath, [WORKER, JSON.stringify(job)]);
const newJob = (name: string): Job => ({ folder: join(root, name), bill: join(root, `${name}.txt`) });
const billOf = (job: Job) => readFileSync(job.bill, "utf8").trim().split("\n");
const eighth = moments[7]!;

/** Three days and two decisions in this process. The open after each moment differs from the close before it. */
async function small(folder: string, answers: (string | Error)[]) {
  const day = (n: number, open: number, close: number) => ({ start: `2026-03-0${n}T00:00Z`,
    end: `2026-03-0${n + 1}T00:00Z`, open, close, high: Math.max(open, close), low: Math.min(open, close) });
  const asked: string[] = [];
  const ask = async (text: string) => {
    asked.push(text);
    const answer = answers.shift() ?? assert.fail("asked too often");
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const run = () => replay({ prices: [day(1, 90, 95), day(2, 100, 104), day(3, 110, 99)],
    moments: ["2026-03-02T00:00Z", "2026-03-03T00:00Z"], question: honestQuestion,
    model: { name: "fixed answers", ask }, folder: join(root, folder) });
  return { run, asked };
}

test("A4: after SIGKILL in call 8 nothing is asked twice, and the unknown answer is named", async () => {
  const job = newJob("crash");
  await assert.rejects(work({ ...job, dieInCall: 8 }), { signal: "SIGKILL" });
  assert.equal(billOf(job).length, 8);
  const { stdout } = await work(job);
  const asked = join(job.folder, `${eighth}.asked`);
  assert.match(stdout, /^PARTIAL: 19 of 20\b/);
  assert.ok(stdout.includes(`${eighth}: unknown, perhaps paid: ${asked}`), stdout);
  assert.equal(billOf(job).length, 8 + 12);
  assert.equal(new Set(billOf(job)).size, 20);

  rmSync(asked);
  assert.match((await work(job)).stdout, /^20 of 20\b/);
  assert.equal(billOf(job).length, 21);
  assert.equal(billOf(job)[20], billOf(job)[7]);
});

test("A5: two processes on one folder ask every question once", async () => {
  const job = { ...newJob("two"), waitMs: 20 };
  await Promise.all([work(job), work(job)]);
  assert.equal(billOf(job).length, 20);
  assert.equal(new Set(billOf(job)).size, 20);
  assert.match((await work(job)).stdout, /^20 of 20\b/);
  assert.equal(billOf(job).length, 20);
});

test("A6: changed input or a missing run.json is refused by name", async () => {
  const job = newJob("changed");
  await work(job);
  for (const change of ["prices", "questions", "model"] as const) {
    await assert.rejects(work({ ...job, change }), { stderr: new RegExp(`REFUSED: ${change} changed`) });
  }
  rmSync(join(job.folder, "run.json"));
  await assert.rejects(work(job), { stderr: /REFUSED: .* no run\.json/ });
  assert.equal(billOf(job).length, 20);
});

test("A7: an error of the model reaches the caller, and only the other moments are asked later", async () => {
  const { run, asked } = await small("error", [new Error("no money left"), "flat"]);
  await assert.rejects(run(), { message: "no money left" });
  assert.equal(asked.length, 1);
  const result = await run();
  assert.deepEqual([result.readable, result.total, asked.length], [1, 2, 2]);
  assert.match(result.missing[0]!, /^2026-03-02T00:00Z: unknown/);
  assert.notEqual(asked[0], asked[1]);
});

test("A8: an unreadable answer is no position and is not asked again", async () => {
  const { run, asked } = await small("unreadable", ["buy maybe", " LONG\n"]);
  await run();
  const result = await run();
  assert.equal(asked.length, 2);
  assert.match(describe(result), /^PARTIAL: 1 of 2\b.*-10%.*\n.*2026-03-02T00:00Z: unreadable: "buy maybe"/);
  const none = await (await small("none", ["", "short"])).run();
  assert.deepEqual([none.score, none.alwaysLong], [null, null]);
  assert.match(describe(none), /^PARTIAL: 0 of 2\. Score —, always long —\n/);
});

test("A9: the score equals a sum done by hand", async () => {
  const long = await (await small("long", ["long", "long"])).run();
  // 100 -> 110 is +10%, 110 -> 99 is -10%. From the closes seen before (95, 104) it would be another sum.
  assert.ok(Math.abs(long.score! - 0) < 1e-12);
  const first = await (await small("first", ["Long", "flat"])).run();
  assert.ok(Math.abs(first.score! - 0.1) < 1e-12);
  assert.ok(Math.abs(first.alwaysLong! - 0) < 1e-12);
  assert.equal(describe(first), "2 of 2. Score +10%, always long 0%");
});

