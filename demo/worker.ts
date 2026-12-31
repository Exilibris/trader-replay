// One replay as its own process: node demo/worker.ts '{"folder":"/tmp/run","bill":"/tmp/bill.txt"}'
import { setTimeout } from "node:timers/promises";
import { describe, replay } from "../src/replay.ts";
import { honestQuestion, inventedPrices, moments, scriptedModel } from "./market.ts";

export type Job = {
  folder: string; bill: string; dieInCall?: number; waitMs?: number; change?: "prices" | "questions" | "model";
};

const { folder, bill, dieInCall, waitMs = 0, change }: Job = JSON.parse(process.argv[2]!);
const prices = inventedPrices();
const last = prices.pop()!; // it ends after the last moment, so it is in no question
prices.push(change === "prices" ? { ...last, close: Number((last.close - 0.01).toFixed(2)) } : last);
const model = scriptedModel(bill, async (call) => {
  if (call === dieInCall) process.kill(process.pid, "SIGKILL");
  await setTimeout(waitMs);
});
try {
  const question: typeof honestQuestion = (all, moment) =>
    honestQuestion(all, moment) + (change === "questions" ? " Be careful." : "");
  const name = change === "model" ? "another model" : model.name;
  console.log(describe(await replay({ prices, moments, question, model: { ...model, name }, folder })));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
