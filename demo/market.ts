import { appendFileSync } from "node:fs";
import { known, type Bar, type Model, type Prices } from "../src/replay.ts";

const time = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString().replace(":00.000Z", "Z");
const cents = (price: number) => Math.round(price * 100) / 100;

/** Invented prices: 30 daily bars from a fixed formula. */
export function inventedPrices(seed = 83): Bar[] {
  let state = seed;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  let last = 100;
  return Array.from({ length: 30 }, (_, i) => {
    const open = cents(last * (1 + (random() - 0.5) * 0.01));
    const close = cents(open * (1 + (random() - 0.5) * 0.06));
    const high = cents(Math.max(open, close) * (1 + random() * 0.01));
    const low = cents(Math.min(open, close) * (1 - random() * 0.01));
    last = close;
    return { start: time(i + 1), end: time(i + 2), open, high, low, close };
  });
}

/** One decision a day, from the eleventh day on. */
export const moments = Array.from({ length: 20 }, (_, i) => time(i + 11));

const write = (bars: Prices, moment: string) => [`Daily prices, decision at ${moment}`,
  ...bars.map((b) => `${b.start.slice(0, 10)} open ${b.open} high ${b.high} low ${b.low} close ${b.close}`),
  "Answer with one word: long or flat."].join("\n");

/** Takes the bars that have ended. */
export const honestQuestion = (prices: Prices, moment: string) => write(known(prices, moment), moment);
/** The mistake: takes the bars that have started, so the row of the running day is in, with its close. */
export const startedQuestion = (prices: Prices, moment: string) =>
  write(prices.filter((bar) => bar.start <= moment), moment);

/** Says "long" if the last bar in the question closed above its open. Every call adds a line to the bill. */
export function scriptedModel(bill: string, during = async (_call: number) => {}): Model {
  let calls = 0;
  return {
    name: "script: long after a rising bar",
    async ask(text) {
      appendFileSync(bill, `${text.split("\n")[0]}\n`);
      await during(++calls);
      const [, open, close] = [...text.matchAll(/open (\S+) .* close (\S+)/g)].at(-1)!;
      return Number(close) > Number(open) ? "long" : "flat";
    },
  };
}
