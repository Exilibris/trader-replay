/** One row of the price history. It is known from its `end` on. Times look like 2026-01-11T00:00Z. */
export type Bar = Readonly<{ start: string; end: string; open: number; high: number; low: number; close: number }>;
export type Prices = readonly Bar[];

/** Checks the input and returns a frozen copy. Other fields are dropped: the leak check could not vouch for them. */
export function checkedPrices(prices: Prices, moments: readonly string[]): Prices {
  prices.forEach((bar, i) => {
    const name = `bar ${i + 1} (${bar.start})`;
    checkTime(bar.start, `bar ${i + 1}`);
    checkTime(bar.end, `bar ${i + 1}`);
    if (bar.end <= bar.start) refuse(`${name} does not end after its start`);
    if (i > 0 && bar.start < prices[i - 1]!.end) refuse(`${name} starts before the bar before it ends`);
    const { open, high, low, close } = bar;
    const possible = [open, high, low, close].every(Number.isFinite)
      && low > 0 && low <= Math.min(open, close) && high >= Math.max(open, close);
    if (!possible) refuse(`${name} has prices that are not positive, or outside its low and high`);
  });
  if (moments.length === 0) refuse("there are no moments");
  moments.forEach((moment, i) => {
    checkTime(moment, `moment ${i + 1}`);
    if (i > 0 && moment <= moments[i - 1]!) refuse(`moment ${moment} is not after the moment before it`);
    if (known(prices, moment).length === 0) refuse(`no bar is known at ${moment}`);
    if (!prices.some((bar) => bar.start >= moment)) refuse(`no bar starts at or after ${moment}`);
  });
  return Object.freeze(prices.map(({ start, end, open, high, low, close }) =>
    Object.freeze({ start, end, open, high, low, close })));
}

function refuse(reason: string): never {
  throw new Error(`REFUSED: ${reason}. Nothing was asked.`);
}

function checkTime(time: string, name: string): void {
  const date = new Date(time);
  const same = !Number.isNaN(date.getTime()) && date.toISOString().replace(":00.000Z", "Z") === time;
  if (!same) refuse(`${name}: time ${JSON.stringify(time)} is not a real time like 2026-01-11T00:00Z`);
}

/** The bars that have ended at this moment. */
export function known(prices: Prices, moment: string): Prices {
  return prices.filter((bar) => bar.end <= moment);
}

/** The same past with three other futures. Each one shows a leak that the other two can miss. */
export function changedHistories(prices: Prices, moment: string): Prices[] {
  const past = known(prices, moment);
  const later = prices.slice(past.length);
  const highest = past.reduce((most, bar) => Math.max(most, bar.high), 0);
  const lowest = past.reduce((least, bar) => Math.min(least, bar.low), Infinity);
  const change = (bar: Bar, from: number, to: number): Bar => {
    const [open, close] = [Number(from.toPrecision(6)), Number(to.toPrecision(6))];
    return { ...bar, open, close, high: Math.max(open, close), low: Math.min(open, close) };
  };
  const rising = later.map((bar, i) => change(bar, highest * (2 + i), highest * (3 + i)));
  const falling = later.map((bar, i) => change(bar, lowest / (2 + i), lowest / (3 + i)));
  return [[...past, ...rising], [...past, ...falling], past];
}
