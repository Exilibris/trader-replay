import { hash, openFolder } from "./folder.ts";
import { checkedQuestions, type Question } from "./leak.ts";
import { checkedPrices, type Prices } from "./prices.ts";
import { score, type Result } from "./score.ts";

export { known, type Bar, type Prices } from "./prices.ts";
export { describe, type Result } from "./score.ts";
export type { Question } from "./leak.ts";

export type Model = {
  /** Includes every setting that matters. Another name needs another folder. */
  name: string;
  ask(text: string): Promise<string>;
};

export type Replay = {
  prices: Prices;
  /** The times of the decisions, in order. */
  moments: readonly string[];
  question: Question;
  model: Model;
  /** Where the answers are kept. */
  folder: string;
};

/** Asks what has not been asked yet and scores all answers. Before the first call it checks every question. */
export async function replay({ prices, moments, question, model, folder }: Replay): Promise<Result> {
  const bars = checkedPrices(prices, moments);
  const questions = checkedQuestions(bars, moments, question);
  const run = openFolder(folder, {
    prices: hash(bars),
    questions: hash(moments.map((moment, i) => [moment, questions[i]])),
    model: model.name,
  });
  for (const [i, moment] of moments.entries()) {
    const text = questions[i]!;
    // The claim is on disk before the call. A crash from here on leaves "unknown", never a second payment.
    if (run.answer(moment) === undefined && run.claim(moment, text)) run.save(moment, await model.ask(text));
  }
  return score(bars, moments.map((moment) =>
    ({ moment, text: run.answer(moment), askedFile: run.askedFile(moment) })));
}
