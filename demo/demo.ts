import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, replay } from "../src/replay.ts";
import { percent, score } from "../src/score.ts";
import { honestQuestion, inventedPrices, moments, scriptedModel, startedQuestion } from "./market.ts";
import type { Job } from "./worker.ts";

const root = mkdtempSync(join(tmpdir(), "trader-replay-"));
process.once("exit", () => rmSync(root, { recursive: true, force: true }));
process.once("SIGINT", () => process.exit(130));

const WORKER = fileURLToPath(new URL("./worker.ts", import.meta.url));
const work = (job: Job) => promisify(execFile)(process.execPath, [WORKER, JSON.stringify(job)]);
const say = (text: string) => console.log(text.replace(/^/gm, "   "));
const bill = (file: string) => existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];

function expect(condition: boolean, what: string): void {
  if (!condition) throw new Error(`The demo expected something else: ${what}`);
}

async function leak(): Promise<void> {
  console.log("1. The leak: one question takes the bars that have started, the other those that have ended");
  const prices = inventedPrices();
  const file = join(root, "leak.txt");
  const model = scriptedModel(file);
  const refusal = await replay({ prices, moments, question: startedQuestion, model, folder: join(root, "started") })
    .then(() => "accepted", (error: Error) => error.message);
  say(`${refusal}\nbill: ${bill(file).length}`);
  expect(refusal.startsWith("LEAK at ") && bill(file).length === 0, "a leak, and nothing on the bill");

  const honest = await replay({ prices, moments, question: honestQuestion, model, folder: join(root, "ended") });
  say(`bars that have ended: ${describe(honest)}`);
  // Past the check, straight to the free script: this is the score that the leak would have shown.
  const unchecked = scriptedModel(join(root, "unchecked.txt"));
  const answers = await Promise.all(moments.map(async (moment) =>
    ({ moment, text: await unchecked.ask(startedQuestion(prices, moment)), askedFile: "" })));
  const leaky = score(prices, answers);
  say(`without the check, the leak would have shown: ${percent(leaky.score)}`);
  expect(honest.readable === 20 && leaky.score! > honest.score!, "20 answers, and a leak that looks better");
}

async function crash(job: Job): Promise<void> {
  console.log("\n2. The crash: the process is killed with SIGKILL inside its 8th call, a new one takes over");
  const signal = await work({ ...job, dieInCall: 8 }).then(() => "none", (error) => error.signal);
  say(`killed by ${signal}, bill: ${bill(job.bill).length}`);
  expect(signal === "SIGKILL" && bill(job.bill).length === 8, "a killed process and 8 lines");

  const second = (await work(job)).stdout.trim();
  say(`${second}\nbill: ${bill(job.bill).length}, repeated: ${bill(job.bill).length - new Set(bill(job.bill)).size}`);
  const asked = join(job.folder, `${moments[7]}.asked`);
  expect(second.startsWith("PARTIAL: 19 of 20") && second.includes(asked), "19 of 20 and the path of the unknown one");
  expect(bill(job.bill).length === 20 && new Set(bill(job.bill)).size === 20, "20 lines, none twice");

  rmSync(asked);
  const third = (await work(job)).stdout.trim();
  say(`a person deletes that file and accepts to pay again\n${third}\nbill: ${bill(job.bill).length}`);
  expect(third.startsWith("20 of 20") && bill(job.bill).length === 21, "20 of 20 and 21 lines");
}

async function changedPrice(job: Job): Promise<void> {
  console.log("\n3. The changed price: the last close is corrected by a cent");
  const refusal: string = await work({ ...job, change: "prices" }).then(() => "accepted", (error) => error.stderr.trim());
  say(`${refusal}\nbill: ${bill(job.bill).length}`);
  expect(refusal.startsWith("REFUSED: prices changed") && bill(job.bill).length === 21, "a refusal and the same bill");
}

try {
  const job = { folder: join(root, "run"), bill: join(root, "bill.txt") };
  await leak();
  await crash(job);
  await changedPrice(job);
  console.log("\nThe prices are invented and the model is a script: this shows nothing about profit.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
