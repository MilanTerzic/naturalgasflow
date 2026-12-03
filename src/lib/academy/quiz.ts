// Gas Academy Level 1 final test. The answer keys must stay on the server: the browser gets
// the questions through getAcademyQuiz (src/lib/data/academy.functions.ts) without them, and
// submissions are graded there. Imported only by that server module and by unit tests.
// Numbers in the questions are illustrative, as in the lessons.

export interface AcademyQuestion {
  id: string;
  lesson: string;
  text: string;
  options: string[];
  /** Index into `options`. */
  correct: number;
  /** Shown after submission. */
  explanation: string;
}

export const ACADEMY_LEVEL = 1;
export const ACADEMY_TITLE = "Level 1 Balkan Gas Trader";

export const ACADEMY_QUESTIONS: AcademyQuestion[] = [
  // 1 · How European gas markets work
  {
    id: "q01",
    lesson: "ga01",
    text: "What is a hub's virtual trading point?",
    options: [
      "A notional point inside an entry-exit zone where gas changes hands regardless of where it physically flows",
      "The physical border point where two pipelines meet",
      "The storage site where traded gas is kept",
      "An online platform for booking capacity",
    ],
    correct: 0,
    explanation: "Gas that has entered the zone can be traded at the virtual point without tracing its physical path.",
  },
  {
    id: "q02",
    lesson: "ga01",
    text: "TTF is at 40.00 €/MWh and CEGH at 41.50 €/MWh. What is the CEGH basis to TTF?",
    options: ["+1.50 €/MWh", "−1.50 €/MWh", "+81.50 €/MWh", "+3.75%"],
    correct: 0,
    explanation: "Basis = regional hub − benchmark = 41.50 − 40.00 = +1.50 €/MWh.",
  },
  // 2 · Units
  {
    id: "q03",
    lesson: "ga02",
    text: "Using 10.55 GWh per mcm, how much energy is a flow of 4 mcm/d?",
    options: ["42.2 GWh/d", "10.55 GWh/d", "4.0 GWh/d", "0.38 GWh/d"],
    correct: 0,
    explanation: "4 × 10.55 = 42.2 GWh/d.",
  },
  {
    id: "q04",
    lesson: "ga02",
    text: "A capacity of 1,000,000 kWh/h held for a whole gas day equals:",
    options: ["24 GWh/d", "1 GWh/d", "1,000 MWh/d", "41.7 MWh/d"],
    correct: 0,
    explanation: "1,000,000 kWh/h × 24 h = 24,000,000 kWh = 24 GWh per day.",
  },
  // 3 · Balkan exchanges
  {
    id: "q05",
    lesson: "ga03",
    text: "Trades: 20 MWh at 30.00 €/MWh and 60 MWh at 34.00 €/MWh. What is the VWAP?",
    options: ["33.00 €/MWh", "32.00 €/MWh", "34.00 €/MWh", "31.00 €/MWh"],
    correct: 0,
    explanation: "(20 × 30 + 60 × 34) / 80 = (600 + 2,040) / 80 = 33.00 €/MWh.",
  },
  {
    id: "q06",
    lesson: "ga03",
    text: "BGH shows a 3 €/MWh jump on a day with two small trades. What should you do first?",
    options: [
      "Check traded volume and trade count before treating the move as real",
      "Trade immediately, since any move on BGH is reliable",
      "Ignore BGH completely and use TTF instead",
      "Average it with the BRM price",
    ],
    correct: 0,
    explanation: "Thin regional markets can move on a few small trades; a price backed by little volume says little about the market.",
  },
  // 4 · Infrastructure
  {
    id: "q07",
    lesson: "ga04",
    text: "Which route carries TurkStream gas from Bulgaria through Serbia to Hungary?",
    options: [
      "Kireevo/Zaječar → Gastrans → Kiskundorozsma 2/Horgoš",
      "Negru Vodă/Kardam → Csanádpalota",
      "Kulata/Sidirokastro → Drávaszerdahely",
      "Kalotina → Mosonmagyaróvár",
    ],
    correct: 0,
    explanation: "The Gastrans pipeline runs from Kireevo/Zaječar on the Bulgarian border to Kiskundorozsma 2/Horgoš on the Hungarian border.",
  },
  {
    id: "q08",
    lesson: "ga04",
    text: "Kireevo exit has 30 GWh/d available, Kiskundorozsma 2 entry 25 GWh/d and the Gastrans exit 20 GWh/d. How much can move from Bulgaria to Hungary?",
    options: ["20 GWh/d", "25 GWh/d", "30 GWh/d", "75 GWh/d"],
    correct: 0,
    explanation: "A route carries no more than its tightest linked leg: 20 GWh/d.",
  },
  // 5 · Capacity
  {
    id: "q09",
    lesson: "ga05",
    text: "What is the main difference between firm and interruptible capacity?",
    options: [
      "The TSO may curtail interruptible capacity when the network is congested",
      "Interruptible capacity is always more expensive",
      "Firm capacity can only be booked for a year",
      "Interruptible capacity has no tariff",
    ],
    correct: 0,
    explanation: "Interruptible capacity is cheaper because the TSO may cut it; firm capacity is cut only in exceptional cases.",
  },
  {
    id: "q10",
    lesson: "ga05",
    text: "A daily product costs 0.002 € per kWh/d for the day and the booking is fully used. What is the cost per MWh?",
    options: ["2.00 €/MWh", "0.002 €/MWh", "0.20 €/MWh", "48.00 €/MWh"],
    correct: 0,
    explanation: "1 MWh = 1,000 kWh, so 0.002 × 1,000 = 2.00 €/MWh.",
  },
  // 6 · Nominations
  {
    id: "q11",
    lesson: "ga06",
    text: "At a border, the exit shipper nominates 1,200 MWh and its counterparty nominates 1,000 MWh entry. Under the lesser rule, what is confirmed?",
    options: ["1,000 MWh", "1,200 MWh", "1,100 MWh", "Nothing until they agree"],
    correct: 0,
    explanation: "The lesser rule confirms the smaller of the two matched nominations.",
  },
  {
    id: "q12",
    lesson: "ga06",
    text: "Why does this dashboard treat today's renominations as provisional?",
    options: [
      "They can still change during the gas day and are not measured flows",
      "Renominations are always wrong",
      "TSOs publish them a week late",
      "They are in a different unit",
    ],
    correct: 0,
    explanation: "Shippers can keep renominating during the day; only metered flows and allocations are actuals.",
  },
  // 7 · Balancing
  {
    id: "q13",
    lesson: "ga07",
    text: "A shipper is short 200 MWh and the marginal buy price is 42.00 €/MWh. What does it pay?",
    options: ["8,400 €", "8,000 €", "4,200 €", "Nothing; the TSO covers it"],
    correct: 0,
    explanation: "200 × 42.00 = 8,400 €.",
  },
  {
    id: "q14",
    lesson: "ga07",
    text: "Why is an imbalance usually more expensive than trading the gas yourself?",
    options: [
      "Imbalance prices include a small adjustment or the TSO's marginal trades, so they are worse than the market average",
      "Imbalances are charged in a different currency",
      "Imbalances are settled a year later",
      "There is no cost difference",
    ],
    correct: 0,
    explanation: "Short shippers pay at least the average plus a small adjustment; long shippers receive at most the average minus it.",
  },
  // 8 · Storage
  {
    id: "q15",
    lesson: "ga08",
    text: "Summer gas costs 30.00, winter gas sells at 36.00 and storage costs 4.00 €/MWh. What is the margin?",
    options: ["2.00 €/MWh", "6.00 €/MWh", "10.00 €/MWh", "−4.00 €/MWh"],
    correct: 0,
    explanation: "Spread 36 − 30 = 6.00, minus storage cost 4.00 = 2.00 €/MWh.",
  },
  {
    id: "q16",
    lesson: "ga08",
    text: "Why can a storage that still holds plenty of gas fail to cover a late-winter cold snap?",
    options: [
      "Deliverability falls as the storage empties and pressure drops",
      "Storage can only be used in November",
      "EU rules forbid withdrawals after January",
      "Gas loses energy in storage",
    ],
    correct: 0,
    explanation: "The maximum daily withdrawal shrinks with the fill level, so volume alone does not guarantee supply on a peak day.",
  },
  // 9 · Arbitrage economics
  {
    id: "q17",
    lesson: "ga09",
    text: "The spread is +2.00 €/MWh and the Bulgaria → Hungary route costs 2.60 €/MWh. What is the right call?",
    options: [
      "No trade: the net margin is −0.60 €/MWh",
      "Trade: any positive spread is profit",
      "Trade Hungary → Bulgaria instead",
      "Trade double the volume",
    ],
    correct: 0,
    explanation: "2.00 − 2.60 = −0.60 €/MWh: the spread is inside the no-arbitrage band.",
  },
  {
    id: "q18",
    lesson: "ga09",
    text: "Expected spread 6.00, other transport costs 1.50, fees 0.30, risk buffer 0.70, target margin 1.00 €/MWh. What is the maximum extra capacity bid?",
    options: ["2.50 €/MWh", "6.00 €/MWh", "3.50 €/MWh", "4.50 €/MWh"],
    correct: 0,
    explanation: "6.00 − 1.50 − 0.30 − 0.70 − 1.00 = 2.50 €/MWh.",
  },
  // 10 · Fundamentals
  {
    id: "q19",
    lesson: "ga10",
    text: "Hungary turns much colder than Bulgaria. What does that usually do to the CEEGEX − BGH spread?",
    options: ["Widens it", "Narrows it", "Nothing; weather only affects TTF", "Turns it negative"],
    correct: 0,
    explanation: "Colder weather in Hungary raises Hungarian demand relative to Bulgaria, so CEEGEX tends to gain on BGH.",
  },
  {
    id: "q20",
    lesson: "ga10",
    text: "TTF rallies 5 €/MWh with no change in regional supply or demand. What should you expect for the HU–BG spread?",
    options: [
      "Little change: both hubs tend to move with TTF",
      "A 5 €/MWh wider spread",
      "A 5 €/MWh narrower spread",
      "The spread always doubles",
    ],
    correct: 0,
    explanation: "The spread reflects relative tightness; a general price move lifts both hubs.",
  },
  {
    id: "q21",
    lesson: "ga10",
    text: "More LNG reaches Bulgaria through Greece. What is the likely effect?",
    options: [
      "BGH cheaper relative to CEEGEX, so a wider spread",
      "CEEGEX cheaper, so a narrower spread",
      "No effect on BGH",
      "Gastrans flows must stop",
    ],
    correct: 0,
    explanation: "Extra supply on the Bulgarian side lowers BGH relative to Hungary, widening CEEGEX − BGH.",
  },
  // 11 · Technical analysis
  {
    id: "q22",
    lesson: "ga11",
    text: "The spread is −4.00, its 30-day mean +2.00 and its standard deviation 2.50 €/MWh. What is the z-score?",
    options: ["−2.4", "−1.6", "+2.4", "−6.0"],
    correct: 0,
    explanation: "(−4.00 − 2.00) / 2.50 = −2.4.",
  },
  {
    id: "q23",
    lesson: "ga11",
    text: "When are mean-reversion signals most likely to mislead?",
    options: [
      "When a fundamental change, such as an outage or capacity cut, shifts the spread to a new level",
      "On days with high traded volume",
      "When the spread is inside its normal range",
      "They never mislead on a spread",
    ],
    correct: 0,
    explanation: "Technical tools assume the past range still applies; a regime change breaks that.",
  },
  // 12 · Forecasting
  {
    id: "q24",
    lesson: "ga12",
    text: "Mean 4.00, persistence φ = 0.8 and today's spread −1.00. What does the AR(1) model forecast for tomorrow?",
    options: ["0.00 €/MWh", "−1.00 €/MWh", "4.00 €/MWh", "−0.80 €/MWh"],
    correct: 0,
    explanation: "4.00 + 0.8 × (−1.00 − 4.00) = 4.00 − 4.00 = 0.00 €/MWh.",
  },
  {
    id: "q25",
    lesson: "ga12",
    text: "Why is every spread model compared with the random walk?",
    options: [
      "Because 'tomorrow equals today' is hard to beat at short horizons, so a model must prove it does better out of sample",
      "Because the random walk is always right",
      "Because exchanges require it",
      "Because it gives the widest band",
    ],
    correct: 0,
    explanation: "A model that cannot beat the random walk on unseen days adds noise, not information.",
  },
  // 13 · Playbook
  {
    id: "q26",
    lesson: "ga13",
    text: "Firm capacity is 15 GWh/d, but you can only trade about 10 GWh on BGH without moving the price. How much should you trade?",
    options: ["About 10 GWh", "15 GWh", "25 GWh", "Nothing"],
    correct: 0,
    explanation: "Size to the tightest limit: capacity, liquidity or risk. Here liquidity binds at about 10 GWh.",
  },
  {
    id: "q27",
    lesson: "ga13",
    text: "The spread is wide but only interruptible capacity is left and the nomination deadline is in ten minutes. How should you treat the opportunity?",
    options: [
      "As indicative only, unless you accept the curtailment and matching risk",
      "As a sure profit",
      "As a reason to skip the nomination",
      "As a reason to trade only the BGH leg",
    ],
    correct: 0,
    explanation: "Without firm capacity and time to match nominations, the spread may not be executable.",
  },
];

/** Pass mark: 21 of 27 (about 78%). */
export const ACADEMY_PASS_MARK = 21;

/**
 * The order in which a question's options are shown: a fixed shuffle derived from the
 * question id, so the correct answer is not always in the same place but every user sees the
 * same test. Entry k is the index in `options` of the k-th option shown.
 */
export function servedOrder(q: Pick<AcademyQuestion, "id" | "options">): number[] {
  let seed = 0;
  for (const ch of q.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Questions as the browser sees them: shuffled options, no answer key. */
export function publicQuestions() {
  return ACADEMY_QUESTIONS.map((q) => ({
    id: q.id,
    lesson: q.lesson,
    text: q.text,
    options: servedOrder(q).map((i) => q.options[i]),
  }));
}

/** Grades answers given as positions in the served (shuffled) options. */
export function gradeAcademyQuiz(answers: Record<string, number>) {
  const results = ACADEMY_QUESTIONS.map((q) => {
    const order = servedOrder(q);
    const chosen = Number.isInteger(answers[q.id]) ? answers[q.id] : null;
    const correct = order.indexOf(q.correct);
    return { id: q.id, chosen, correct, ok: chosen === correct, explanation: q.explanation };
  });
  const score = results.filter((r) => r.ok).length;
  return {
    score,
    total: ACADEMY_QUESTIONS.length,
    passed: score >= ACADEMY_PASS_MARK,
    results,
  };
}
