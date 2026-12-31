import { changedHistories, type Prices } from "./prices.ts";

/** Builds the full text for the model. It gets the whole history and must use only what is known at the moment. */
export type Question = (prices: Prices, moment: string) => string;

/** Builds the question for every moment. Throws if one of them depends on a price that came later. */
export function checkedQuestions(prices: Prices, moments: readonly string[], question: Question): string[] {
  return moments.map((moment) => {
    const real = question(prices, moment);
    if (typeof real !== "string") throw new Error(`The question at ${moment} is not a text. Nothing was asked.`);
    const changed = changedHistories(prices, moment).map((history) => textOrError(question, history, moment));
    if (question(prices, moment) !== real) {
      throw new Error(`The question at ${moment} is not repeatable: the same prices gave two texts. Nothing was asked.`);
    }
    const leak = changed.find((text) => text !== real);
    if (leak !== undefined) throw new Error(describeLeak(moment, real.split("\n"), leak.split("\n")));
    return real;
  });
}

function textOrError(question: Question, history: Prices, moment: string): string {
  try {
    return question(history, moment);
  } catch (error) {
    return `(the question throws ${error})`;
  }
}

function describeLeak(moment: string, real: string[], changed: string[]): string {
  let line = 0;
  while (real[line] === changed[line]) line++;
  return `LEAK at ${moment}: this line changes when later prices change
  real prices:     ${real[line] ?? "(no line)"}
  changed prices:  ${changed[line] ?? "(no line)"}
Nothing was asked.`;
}
