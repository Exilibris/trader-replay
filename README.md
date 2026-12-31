# trader-replay

Ask a model to trade on past prices, and it is easy to show it a price that did not exist yet. A daily row dated 11 January already holds that day's close. The model looks brilliant, and nothing crashes.

**What this example proves: change every price that came later. If the question to the model changes by even one character, it contains the future, and the run stops before the first paid call.**

Two more rules protect the answers you paid for: none is bought twice, and old ones are never mixed with new data.

```mermaid
flowchart LR
  prices["price history"] --> build["your question function"]
  changed["same history,<br/>later prices changed"] --> build
  build -->|"both questions"| same{"identical?"}
  same -->|"no"| stop["LEAK<br/>nothing asked"]
  same -->|"yes, at every moment"| folder[("run folder<br/>asked, answered")]
  folder -->|"only what is missing"| model["model"]
  model -->|"saved at once"| folder
  folder --> score["score"]
```

It does not prove that a model can trade. The demo uses invented prices and a script instead of a model, so its scores say nothing about profit.

## Run it

You need Linux or macOS and Node 22.18 or newer. No API key, no account, no runtime dependency.

```bash
npm ci
npm run demo
```

```
1. The leak: one question takes the bars that have started, the other those that have ended
   LEAK at 2026-01-11T00:00Z: this line changes when later prices change
     real prices:     2026-01-11 open 98.5 high 101.5 low 98.37 close 100.73
     changed prices:  2026-01-11 open 203 high 304.5 low 203 close 304.5
   Nothing was asked.
   bill: 0
   bars that have ended: 20 of 20. Score -6%, always long +1%
   without the check, the leak would have shown: +16%

2. The crash: the process is killed with SIGKILL inside its 8th call, a new one takes over
   killed by SIGKILL, bill: 8
   PARTIAL: 19 of 20. Score -6%, always long +4%
     2026-01-18T00:00Z: unknown, perhaps paid: /tmp/trader-replay-VRYLNk/run/2026-01-18T00:00Z.asked
   bill: 20, repeated: 0
   a person deletes that file and accepts to pay again
   20 of 20. Score -6%, always long +1%
   bill: 21

3. The changed price: the last close is corrected by a cent
   REFUSED: prices changed since /tmp/trader-replay-VRYLNk/run was started. Nothing was asked. Use a new folder.
   bill: 21

The prices are invented and the model is a script: this shows nothing about profit.
```

The two questions differ in one word: the leaky one takes bars by `start`, the honest one by `end`. We picked the start number of the price formula so that the honest score is a loss. With 3,000 other start numbers the leaky score was always the better one, but the size of the gap means nothing.

The same claims as tests: `npm test`. Types: `npm run typecheck`.

## Use it

```ts
import { describe, known, replay } from "./src/replay.ts";

const result = await replay({
  prices,   // { start, end, open, high, low, close }, times like "2026-01-11T00:00Z"
  moments,  // the times of the decisions, in order
  question: (prices, moment) => `${JSON.stringify(known(prices, moment).slice(-20))}\nAnswer with one word: long or flat.`,
  model,    // { name, ask(text) }
  folder: "runs/first",
});
console.log(describe(result));
```

- A bar is known from its `end` on. `known(prices, moment)` returns the bars that have ended.
- Your question function gets the whole history, so it can compute any indicator. The check finds out if it used too much.
- `name` must include every setting of the model that matters, because another name needs another folder.
- An answer is `long` or `flat`, in any case. Anything else is kept as "unreadable" and not asked again.
- The score adds up the return of every long position, with the same stake for each. A position starts at the first open at or after its moment and ends where the next one starts; the last ends at the final close. "Always long" covers the same moments.
- If answers are missing, the score of the others always stands behind `PARTIAL: 19 of 20`, with each reason. If none is readable, the score is `—`, not 0%.

### What to do with an unknown answer

`<moment>.asked` without `<moment>.answer` means: the question was sent, or was about to be, and no answer was saved. The process died, the call failed, or another run still waits for it. You may have paid for it. If no other run is working, delete the `.asked` file to ask, and perhaps pay, again.

### A real model

Not run by us: this code passed the type check, but we made no paid call.

```ts
import Anthropic from "@anthropic-ai/sdk";
import { setTimeout } from "node:timers/promises";

const client = new Anthropic({ maxRetries: 0 }); // the SDK would repeat a lost call, which may have been paid for

export const model = {
  name: "claude-opus-5-6, effort low, 4000 tokens",
  async ask(text: string): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try {
        const reply = await client.messages.create({
          model: "claude-opus-5-6", max_tokens: 4000, output_config: { effort: "low" },
          messages: [{ role: "user", content: text }],
        });
        return reply.content.map((block) => block.type === "text" ? block.text : "").join("");
      } catch (error) {
        // A 429 was refused before any work, so it is safe to ask again. Everything else is not.
        if (!(error instanceof Anthropic.RateLimitError) || attempt === 5) throw error;
        await setTimeout(1000 * (Number(error.headers?.get("retry-after")) || 30 * attempt));
      }
    }
  },
};
```

## The rules

| Rule | Where | Test |
|---|---|---|
| **No future in the question.** Every question is built five times before the first call: twice on the real history, and once each with later prices far up, far down and removed. All five must be equal. | `src/leak.ts`, `changedHistories` in `src/prices.ts` | A1, A2, A3 in `test/leak.test.ts` |
| **Bad input is refused.** Times, order, overlaps, impossible prices, moments without a past or a next bar. | `checkedPrices` in `src/prices.ts` | A10 in `test/leak.test.ts` |
| **No answer is bought twice.** The `.asked` file is created before the call, and only one process can create it. The answer is saved at once, by rename. | `claim`, `save` in `src/folder.ts`, the loop in `src/replay.ts` | A4, A5, A7 in `test/replay.test.ts` |
| **Changed input is refused.** `run.json` holds a hash of the prices, a hash of the moments with their questions, and the model name. | `openFolder` in `src/folder.ts` | A6 in `test/replay.test.ts` |
| **A gap is not a zero, and nobody trades at a price already seen.** | `src/score.ts` | A8, A9 in `test/replay.test.ts` |

Why three changed histories? Each finds a leak that the other two miss: "the highest price of the year" shows only when later prices rise, "the lowest" only when they fall, and "bar 10 of 30" only when they are gone.

## Decisions and what they cost

- **Your function gets the whole history, not only the past.** Indicators are usually computed before anyone cuts the data, so we test the whole path instead of trusting one cut. Cost: a function can leak, and is then refused.
- **Three changed histories, not one.** Cost: five builds per question. 2,990 questions on 3,000 bars took 8 seconds on our machine.
- **Questions do not depend on earlier answers,** so all are checked before the first payment. Cost: the model does not know its open position.
- **"Unknown" is not asked again automatically.** Cost: a crash or an expired key leaves one moment for a person.
- **Any change needs a new folder,** even one more day of prices. Cost: that run pays for all its answers again.
- **Returns are added, not compounded.** One wrong decision then weighs the same early and late. Cost: "always long" is not exactly the result of buying once and holding.
- **No rate limit.** This is a library without a network interface. A run makes at most one call of `ask` per moment, one at a time. An `ask` for a real service waits as `Retry-After` says after a 429.

## Similar projects

The leak check is not new. We found no project that joins it to paid answers: check first, pay once, refuse changed data. As of 2026-12-31, from public pages; we ran none of this code.

- [futureleak](https://github.com/Ubaid0786/futureleak) does the same check for Python features, on cut and on noisy data. If you need only the leak check, in Python, use it.
- [peekproof](https://github.com/Thesimpleex/peekproof) has the same idea for pandas and polars. It also measures what a leak is worth and has rules that read the code.
- [freqtrade](https://github.com/freqtrade/freqtrade/blob/develop/docs/lookahead-analysis.md) is a trading bot. Its `lookahead-analysis` repeats backtests and compares indicators, entries and exits with the full run.
- [bar-by-bar](https://github.com/Viprasol-Tech/bar-by-bar) shows an agent only the bars up to now. A look ahead is an error.

## Limits

- **A real model may remember real prices.** [A study](https://arxiv.org/abs/2504.14765) found that models recall them, even when told not to. Only moments after its training are a fair test.
- The check sees only what comes through `prices`. A question that reads a file, a global variable or its own cache escapes it.
- It trusts the times in the data. A wrong `end`, or a price corrected later, passes.
- Three changed histories are evidence, not a proof.
- We prove a killed process, not a power cut.
- Deleting an `.asked` file while another run waits for it can pay twice.
- The score ignores fees.
- File names contain a colon, so Windows is not supported. The run folder needs a file system with hard links.

Left out on purpose: a paid run, news, several assets, position size, parallel calls.

## License

MIT
