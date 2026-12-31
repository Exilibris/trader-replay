import type { Prices } from "./prices.ts";

/** What is known about one moment: the text of the model, or the file that says it was asked. */
export type Answer = { moment: string; text: string | undefined; askedFile: string };

/** `score` and `alwaysLong` cover the readable moments only. They are null if there is none. */
export type Result = {
  readable: number; total: number; missing: string[]; score: number | null; alwaysLong: number | null;
};

/** Adds up the returns of the long positions: the same stake for each, no fees. */
export function score(prices: Prices, answers: readonly Answer[]): Result {
  // Never the close before the moment: the model has seen it, so nobody can still trade at it.
  const entry = (moment: string) => prices.find((bar) => bar.start >= moment)!.open;
  const result = { readable: 0, total: answers.length, missing: [] as string[], score: 0, alwaysLong: 0 };
  answers.forEach(({ moment, text, askedFile }, i) => {
    const word = text?.trim().toLowerCase();
    if (word !== "long" && word !== "flat") {
      result.missing.push(text === undefined ? `${moment}: unknown, perhaps paid: ${askedFile}`
        : `${moment}: unreadable: ${JSON.stringify(text.slice(0, 60))}`);
      return;
    }
    const next = answers[i + 1];
    const change = (next ? entry(next.moment) : prices.at(-1)!.close) / entry(moment) - 1;
    result.readable++;
    result.alwaysLong += change;
    if (word === "long") result.score += change;
  });
  return result.readable > 0 ? result : { ...result, score: null, alwaysLong: null };
}

export function percent(value: number | null): string {
  if (value === null) return "—";
  const whole = Math.round(value * 100);
  return `${whole > 0 ? "+" : ""}${whole}%`;
}

/** The result as text. A gap always stands before the score. */
export function describe({ readable, total, missing, score, alwaysLong }: Result): string {
  return [`${readable < total ? "PARTIAL: " : ""}${readable} of ${total}. `
    + `Score ${percent(score)}, always long ${percent(alwaysLong)}`, ...missing.map((line) => `  ${line}`)].join("\n");
}
