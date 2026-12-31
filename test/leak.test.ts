import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { honestQuestion, startedQuestion } from "../demo/market.ts";
import { checkedQuestions } from "../src/leak.ts";
import { checkedPrices } from "../src/prices.ts";
import { replay, type Bar, type Question } from "../src/replay.ts";

const bar = (day: number, open: number, high: number, low: number, close: number): Bar =>
  ({ start: `2026-03-0${day}T00:00Z`, end: `2026-03-0${day + 1}T00:00Z`, open, high, low, close });
// The highest and the lowest price are both known on 4 March, so the later bars change neither.
const prices = [bar(1, 100, 110, 99, 105), bar(2, 104, 106, 90, 95), bar(3, 96, 101, 95, 100),
  bar(4, 99, 104, 98, 103), bar(5, 102, 105, 97, 98)];
const moment = "2026-03-04T00:00Z";

/** Returns the message of the refusal, after a look that nothing was asked and no folder was made. */
async function refused(question: Question, bars: readonly Bar[] = prices, moments = [moment]): Promise<string> {
  const folder = join(tmpdir(), `trader-replay-never-${process.pid}`);
  let calls = 0;
  const model = { name: "counts its calls", ask: async () => `flat ${++calls}` };
  const message = await replay({ prices: bars, moments, question, model, folder })
    .then(() => "accepted", (error: unknown) => String(error));
  assert.deepEqual([calls, existsSync(folder)], [0, false], message);
  return message;
}

test("A1: the bar that ends at the moment is in the question, the running one is not", () => {
  const byHand = `Daily prices, decision at 2026-03-04T00:00Z
2026-03-01 open 100 high 110 low 99 close 105
2026-03-02 open 104 high 106 low 90 close 95
2026-03-03 open 96 high 101 low 95 close 100
Answer with one word: long or flat.`;
  assert.equal(honestQuestion(prices, moment), byHand);
  assert.deepEqual(checkedQuestions(checkedPrices(prices, [moment]), [moment], honestQuestion), [byHand]);
});

test("A2: a question with a later price is refused, with the moment and the line", async () => {
  const leaks: [Question, string, string][] = [ // each is shown by one changed history only
    [(all) => `Hello\nhighest ${Math.max(...all.map((b) => b.high))}`, "highest 110", "highest 440"],
    [(all) => `Hello\nlowest ${Math.min(...all.map((b) => b.low))}`, "lowest 90", "lowest 22.5"],
    [(all) => `Hello\nbar 3 of ${all.length}`, "bar 3 of 5", "bar 3 of 3"],
    [(all) => `next bar: ${all[3]!.start}`, "next bar: 2026-03-04T00:00Z", "(the question throws TypeError: "],
  ];
  for (const [question, real, changed] of leaks) {
    const message = await refused(question);
    assert.ok(message.includes(`LEAK at ${moment}`), message);
    assert.ok(message.includes(`real prices:     ${real}\n  changed prices:  ${changed}`), message);
  }
  assert.equal(await refused(startedQuestion), `Error: LEAK at ${moment}: this line changes when later prices change
  real prices:     2026-03-04 open 99 high 104 low 98 close 103
  changed prices:  2026-03-04 open 220 high 330 low 220 close 330
Nothing was asked.`);
});

test("A3: a question must be repeatable and cannot alter a bar", async () => {
  assert.match(await refused(() => `lucky number ${Math.random()}`), /not repeatable/);
  assert.match(await refused((all) => `${(all[0] as { close: number }).close = 1}`), /TypeError: .*read only/);
  assert.match(await refused((all) => `${(all as Bar[]).reverse().length}`), /TypeError: .*read only/);
  assert.equal(prices[0]!.close, 105);
});

test("A10: bad input is refused", async () => {
  const [a, b, c, d, e] = prices as [Bar, Bar, Bar, Bar, Bar];
  const late = "2026-03-05T00:00Z";
  const cases: [RegExp, readonly Bar[], string[]?][] = [
    [/bar 3 .* starts before the bar before it ends/, [a, c, b, d, e]],
    [/bar 2 .* starts before the bar before it ends/, [a, { ...b, start: "2026-03-01T23:00Z" }, c, d, e]],
    [/bar 1 .* does not end after its start/, [{ ...a, end: a.start }, b, c, d, e]],
    ...[{ low: 0 }, { low: -1 }, { low: 97 }, { high: 99 }, { open: NaN }, { high: Infinity }, { close: "100" as never }]
      .map((wrong): [RegExp, Bar[]] => [/bar 3 .* prices/, [a, b, { ...c, ...wrong }, d, e]]),
    [/bar 1: time "2026-03-01"/, [{ ...a, start: "2026-03-01" }, b, c, d, e]],
    [/time "2026-02-30T00:00Z"/, prices, ["2026-02-30T00:00Z"]],
    [/time "2026-03-04T00:00:00Z"/, prices, ["2026-03-04T00:00:00Z"]],
    [/2026-03-04T00:00Z is not after/, prices, [late, moment]],
    [/2026-03-04T00:00Z is not after/, prices, [moment, moment]],
    [/no bar is known/, prices, ["2026-03-01T23:59Z"]],
    [/no bar starts/, prices, ["2026-03-05T00:01Z"]],
    [/no moments/, prices, []],
  ];
  for (const [reason, bars, moments] of cases) assert.match(await refused(honestQuestion, bars, moments), reason);
});
