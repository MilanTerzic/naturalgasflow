// Gas Academy: "Balkan Gas Markets & the HU–BG Spread", written lessons on the Academy tab.
// Pure data. Numbers in the worked examples are illustrative, not market quotations or
// tariffs, unless a lesson says they come from this dashboard's own data.

export interface LessonSection {
  heading: string;
  paragraphs: string[];
}

export interface WorkedExample {
  title: string;
  steps: string[];
  result: string;
}

export interface AcademyLesson {
  id: string;
  number: number;
  /** Course part, for grouping in the lesson list. */
  part: string;
  title: string;
  summary: string;
  minutes: number;
  learn: string[];
  sections: LessonSection[];
  example: WorkedExample;
  terms: { term: string; meaning: string }[];
  /** Where the lesson shows up in this dashboard. */
  dashboard?: { to: string; label: string; text: string };
}

export const COURSE_ID = "bg101";
export const COURSE_TITLE = "Balkan Gas Markets & the HU–BG Spread";

const LESSONS: Omit<AcademyLesson, "number">[] = [
  // ---------------------------------------------------------------- Part 1: Foundations
  {
    id: "ga01",
    part: "Foundations",
    title: "How European Gas Markets Work",
    summary:
      "Where Europe's gas comes from, how hubs and entry-exit zones work, and the trading time frames from forwards to balancing.",
    minutes: 6,
    learn: [
      "Europe's main supply sources and the Balkan corridors",
      "Entry-exit zones and virtual trading points",
      "Benchmark and regional hubs, and the basis between them",
      "Trading time frames and the gas day",
    ],
    sections: [
      {
        heading: "Where the gas comes from",
        paragraphs: [
          "Europe produces only part of the gas it uses. The rest arrives by pipeline, mainly from Norway, North Africa and Azerbaijan, and as LNG shipped from the United States, Qatar and other exporters. Russian pipeline gas still reaches South-East Europe through TurkStream, while transit through Ukraine stopped at the start of 2025.",
          "The Balkans depend on a few corridors: TurkStream gas entering Bulgaria from Türkiye, LNG and Azerbaijani gas arriving from Greece, Romanian production, and gas from Austria, Slovakia and Croatia on the Hungarian side. Lesson 4 maps them.",
        ],
      },
      {
        heading: "Entry-exit zones and virtual trading points",
        paragraphs: [
          "Each country's transmission network is run by a transmission system operator (TSO) and forms an entry-exit zone. Gas enters through entry points (borders, LNG terminals, production, storage) and leaves through exit points (borders, distribution, power plants, storage).",
          "Inside a zone, gas is traded at a virtual trading point. A trader who has brought gas into the zone can sell it to anyone in the zone without caring where it physically flows. That virtual point is what we call a hub.",
        ],
      },
      {
        heading: "Benchmark and regional hubs",
        paragraphs: [
          "TTF in the Netherlands is Europe's benchmark: the most liquid hub, where most forward trading happens. Regional hubs trade at a premium or discount to it, called the basis. CEGH in Austria is the western anchor for Hungary. In our region the exchanges are CEEGEX (Hungary), Balkan Gas Hub (Bulgaria) and BRM (Romania), covered in lesson 3.",
          "Serbia has no liquid traded hub of its own. The prices that matter for Serbian flows are the hubs on either side: CEEGEX to the north and BGH to the south-east. Their difference, the HU–BG spread, is what this course builds up to.",
        ],
      },
      {
        heading: "Time frames and the gas day",
        paragraphs: [
          "Gas is traded years ahead as forwards and futures, months ahead as month-ahead products, the day before delivery as day-ahead, and during the delivery day as within-day. Whatever is still out of balance on the day is settled through the balancing regime (lesson 7).",
          "Delivery is organised by gas day: in Europe a gas day runs from 06:00 to 06:00 local Central European time (05:00 to 05:00 UTC in winter). Flows, nominations and day-ahead prices all refer to gas days, not calendar days.",
        ],
      },
    ],
    example: {
      title: "Reading a basis (illustrative figures)",
      steps: [
        "TTF day-ahead: 40.00 €/MWh",
        "CEGH day-ahead: 41.50 €/MWh",
        "Basis CEGH − TTF = 41.50 − 40.00",
      ],
      result:
        "CEGH trades 1.50 €/MWh above TTF: roughly what it costs to bring gas from north-west Europe to Austria, plus local supply and demand.",
    },
    terms: [
      { term: "TSO", meaning: "Transmission system operator: runs the high-pressure network of one zone." },
      { term: "Hub", meaning: "A virtual trading point where gas in one entry-exit zone changes hands." },
      { term: "Basis", meaning: "The price difference between a regional hub and a benchmark hub such as TTF." },
      { term: "Gas day", meaning: "06:00 to 06:00 Central European time; the unit of delivery." },
    ],
  },
  {
    id: "ga02",
    part: "Foundations",
    title: "Units: Energy, Volume and Capacity",
    summary:
      "Why gas is traded in MWh but measured in cubic metres, how to convert between them, and the difference between kWh/h and kWh/d.",
    minutes: 5,
    learn: [
      "Energy (MWh) versus volume (mcm)",
      "Calorific value and the 10.55 GWh/mcm factor",
      "Hourly rates versus daily quantities",
      "Prices in BGN and RON",
    ],
    sections: [
      {
        heading: "Energy, not volume",
        paragraphs: [
          "Gas is bought and sold by its energy content, in MWh (megawatt-hours), and priced in €/MWh. Pipelines and statistics often report volume instead: cubic metres, usually million cubic metres (mcm) per day.",
          "The link between the two is the calorific value: how much energy one cubic metre contains. It depends on the gas composition, so the same volume can hold slightly different energy depending on where the gas came from.",
        ],
      },
      {
        heading: "Gross calorific value and the dashboard factor",
        paragraphs: [
          "European trading and transmission use the gross calorific value (GCV), which counts the heat recovered when the water vapour in the flue gas condenses. A typical natural gas has roughly 10.5 to 11 kWh per cubic metre on that basis.",
          "This dashboard converts with 1 mcm = 10.55 GWh. It is an approximation: when a TSO publishes energy directly, that figure is better than a converted volume.",
        ],
      },
      {
        heading: "Rates, quantities and currencies",
        paragraphs: [
          "Capacity is often expressed as an hourly rate, kWh/h, while daily flows and nominations are quantities per gas day, kWh/d. A rate of 1 kWh/h held for 24 hours equals 24 kWh/d. Mixing the two is one of the most common errors when comparing capacity with flows.",
          "Regional prices are not always in euros. BGH also publishes prices in Bulgarian lev, pegged at 1.95583 BGN per euro. BRM prices are in Romanian lei and must be converted with the National Bank of Romania's daily euro rate. Some tariffs are set in local currency too, so a route's cost in €/MWh moves with exchange rates.",
        ],
      },
    ],
    example: {
      title: "From mcm to euros (illustrative figures)",
      steps: [
        "Flow: 5 mcm/d × 10.55 GWh/mcm = 52.75 GWh/d = 52,750 MWh/d",
        "Value at 40 €/MWh: 52,750 × 40 = 2,110,000 €",
        "Capacity: 2,000,000 kWh/h × 24 h = 48 GWh/d ≈ 4.55 mcm/d",
        "A BRM price of 200 RON/MWh at 5.00 RON/EUR = 40.00 €/MWh",
      ],
      result: "Five mcm a day is worth about 2.1 million euros at 40 €/MWh, more than a 2 GWh/h pipe can carry in a day.",
    },
    terms: [
      { term: "mcm", meaning: "Million cubic metres." },
      { term: "GCV", meaning: "Gross calorific value: energy per cubic metre including condensation heat." },
      { term: "kWh/h", meaning: "An hourly rate, used for capacity." },
      { term: "kWh/d", meaning: "A daily quantity, used for flows and nominations." },
    ],
    dashboard: {
      to: "/balance",
      label: "Gas Balance",
      text: "The unit switch in the header shows every flow in mcm/d or GWh/d using this factor.",
    },
  },
  // ---------------------------------------------------------------- Part 2: The Balkan market
  {
    id: "ga03",
    part: "The Balkan market",
    title: "How the Balkan Gas Exchanges Work",
    summary:
      "CEEGEX, Balkan Gas Hub and BRM: what they trade, how trading and index prices work, and how to read thin regional markets.",
    minutes: 7,
    learn: [
      "Day-ahead, within-day and weekend products",
      "Continuous order books and BRM's ring sessions",
      "VWAP and settlement prices, and which one this dashboard uses",
      "Liquidity, collateral and how an exchange trade reaches the TSO",
    ],
    sections: [
      {
        heading: "Products",
        paragraphs: [
          "A day-ahead product delivers a constant flow over the next gas day. A within-day product delivers over the rest of the current gas day. Weekend products cover Saturday and Sunday together, and some exchanges list balance-of-month products. Futures and month-ahead products exist too, but for the HU–BG spread the day-ahead market is where the action is.",
        ],
      },
      {
        heading: "The three regional exchanges",
        paragraphs: [
          "CEEGEX is the Hungarian gas spot exchange, trading gas at the Hungarian virtual point (often labelled MGP in data feeds). It runs a continuous order book: buy and sell orders wait in the book and a trade happens whenever a new order meets one already waiting.",
          "Balkan Gas Hub (BGH) runs the Bulgarian gas exchange, with continuous day-ahead and within-day trading at the Bulgarian virtual trading point. It publishes prices in euros and lev.",
          "BRM, the Romanian commodity exchange, trades gas in separate sessions called rings: a Day Ahead ring, a Within Day ring and rings for weekend, Monday and balance-of-month products. Prices are in RON/MWh. Greece's HEnEx also runs a gas trading platform, relevant for gas that reaches Bulgaria from the south.",
        ],
      },
      {
        heading: "Index prices",
        paragraphs: [
          "A continuous market produces many trades at different prices, so exchanges publish index prices. The volume-weighted average price (VWAP) averages all trades of a product, each weighted by its volume. A settlement price is the exchange's official end-of-day price, used for margining.",
          "This dashboard uses the VWAP as the main day-ahead price for CEEGEX and BGH and falls back to the settlement price only when there is no VWAP. Always compare like with like: the same product, the same delivery day and the same kind of index on both sides of a spread.",
        ],
      },
      {
        heading: "Liquidity, collateral and delivery",
        paragraphs: [
          "Regional exchanges are much less liquid than TTF. A price made from two small trades says less than one made from hundreds; check the traded volume and the number of trades before trusting a move. On thin days the spread can jump without any change in fundamentals.",
          "Members post collateral and trades are cleared, so the counterparty is the exchange or its clearing house rather than another trader. After a trade, the exchange notifies the TSO, and the gas changes hands at the virtual trading point. That is why you need a balancing position in each country you trade in.",
        ],
      },
    ],
    example: {
      title: "Computing a VWAP (illustrative figures)",
      steps: [
        "Trades: 10 MWh at 40.00, 30 MWh at 42.00, 20 MWh at 41.00 €/MWh",
        "Value: 400 + 1,260 + 820 = 2,480 €",
        "Volume: 10 + 30 + 20 = 60 MWh",
        "VWAP = 2,480 / 60",
      ],
      result: "The VWAP is 41.33 €/MWh; the simple average of the three prices would be 41.00.",
    },
    terms: [
      { term: "Day-ahead", meaning: "Delivery over the next gas day." },
      { term: "Within-day", meaning: "Delivery over the rest of the current gas day." },
      { term: "VWAP", meaning: "Volume-weighted average price of all trades in a product." },
      { term: "Ring", meaning: "A BRM trading session for one product type, such as Day Ahead." },
    ],
    dashboard: {
      to: "/arbitrage",
      label: "HU ↔ BG Arbitrage",
      text: "The Arbitrage tab compares CEEGEX and BGH day-ahead prices and shows how much each market traded.",
    },
  },
  {
    id: "ga04",
    part: "The Balkan market",
    title: "Balkan Gas Infrastructure",
    summary:
      "The pipelines, border points, LNG terminals and storage that decide where gas can flow between Bulgaria, Serbia, Romania and Hungary.",
    minutes: 8,
    learn: [
      "The TurkStream corridor through Bulgaria and Serbia to Hungary",
      "Southern supply: IGB, TAP and the Greek LNG terminals",
      "Romania, Croatia and the other routes into Hungary",
      "Storage in the region",
    ],
    sections: [
      {
        heading: "The TurkStream corridor",
        paragraphs: [
          "TurkStream gas enters Bulgaria at Strandzha 2 from Türkiye and crosses Bulgaria on the Bulgartransgaz network built for it (often called Balkan Stream). It enters Serbia at Kireevo/Zaječar onto the Gastrans pipeline and leaves for Hungary at Kiskundorozsma 2/Horgoš. Serbia takes part of this gas for itself and for Bosnia.",
          "Older routes still exist: Kalotina/Dimitrovgrad between Bulgaria and Serbia, and Kiskundorozsma (Horgoš 1) from Hungary to Serbia, operated by Transportgas Srbija. These carry far less than the Gastrans line but matter for Serbian supply and for flows from Hungarian storage.",
        ],
      },
      {
        heading: "Supply from the south",
        paragraphs: [
          "Azerbaijani gas reaches Greece through TAP and enters Bulgaria through the Interconnector Greece–Bulgaria (IGB), from Komotini to Stara Zagora. LNG lands at Revithoussa near Athens and at the Alexandroupolis floating terminal, and can be shipped north through the Greek network to Kulata/Sidirokastro or via IGB.",
          "More southern gas reaching Bulgaria tends to make BGH cheaper relative to Hungary. An outage on IGB, TAP or a Greek terminal does the opposite.",
        ],
      },
      {
        heading: "Romania and the other routes into Hungary",
        paragraphs: [
          "Romania and Bulgaria are linked at Negru Vodă/Kardam (the Trans-Balkan route) and at Ruse/Giurgiu. Romania and Hungary are linked at Csanádpalota. Together with Greece, Bulgaria and Slovakia these form the Vertical Gas Corridor that regional TSOs are developing for south-to-north flows.",
          "Hungary also imports from Austria at Mosonmagyaróvár, from Slovakia at Balassagyarmat and from Croatia, including Krk LNG, at Drávaszerdahely, and exports to Ukraine at Beregdaróc/Bereg. Strong Hungarian exports to Ukraine tighten the Hungarian market.",
        ],
      },
      {
        heading: "Storage",
        paragraphs: [
          "Hungary has large storage relative to its demand, which can cap price spikes in winter. Bulgaria relies mainly on Chiren. Serbia has Banatski Dvor and also keeps gas in Hungarian storage. Romania has several sites. Lesson 8 explains how storage behaves; for the spread, what counts is how much each side can still withdraw on a cold day.",
        ],
      },
    ],
    example: {
      title: "Tracing a route (illustrative capacities)",
      steps: [
        "Gas leaves Bulgaria at Kireevo: exit capacity available 30 GWh/d",
        "It crosses Gastrans and enters Hungary at Kiskundorozsma 2: entry available 25 GWh/d",
        "Firm capacity left on the Serbian exit to Hungary: 20 GWh/d",
        "The route can carry the smallest of the linked legs",
      ],
      result: "Only 20 GWh/d can move from Bulgaria to Hungary that day, however wide the spread.",
    },
    terms: [
      { term: "Gastrans", meaning: "The Serbian pipeline from Kireevo/Zaječar to Kiskundorozsma 2/Horgoš." },
      { term: "IGB", meaning: "Interconnector Greece–Bulgaria, Komotini to Stara Zagora." },
      { term: "Vertical Gas Corridor", meaning: "The planned south-to-north route GR–BG–RO–HU–SK." },
      { term: "FSRU", meaning: "Floating storage and regasification unit, such as Alexandroupolis." },
    ],
    dashboard: {
      to: "/region",
      label: "Balkan Map",
      text: "The Balkan Map shows every border point named here with its daily physical flow and capacity.",
    },
  },
  {
    id: "ga05",
    part: "The Balkan market",
    title: "Transmission Capacity and Tariffs",
    summary:
      "How shippers book the right to move gas across borders, firm versus interruptible capacity, auctions and what capacity costs per MWh.",
    minutes: 6,
    learn: [
      "Entry and exit capacity at a border point",
      "Firm, interruptible and commercial reverse products",
      "Yearly to within-day products and auctions",
      "Converting a capacity tariff into €/MWh",
    ],
    sections: [
      {
        heading: "Booking entry and exit",
        paragraphs: [
          "To move gas from one zone to another, a shipper needs exit capacity out of the first system and entry capacity into the next at the border point between them. Neighbouring TSOs usually sell the two sides together as bundled capacity.",
          "Capacity is a right to flow up to a booked quantity. It has to be paid whether or not it is used, which is why the cost per MWh rises when a booking is only partly used.",
        ],
      },
      {
        heading: "Firm, interruptible and reverse",
        paragraphs: [
          "Firm capacity can only be cut in exceptional circumstances. Interruptible capacity is cheaper but the TSO may curtail it when the network is congested. Flows against the main physical direction are often offered as commercial reverse (backhaul) capacity: it works by netting against forward nominations, so it can shrink when forward flows fall.",
        ],
      },
      {
        heading: "Products and auctions",
        paragraphs: [
          "Capacity is sold as yearly, quarterly, monthly, daily and within-day products, mostly in auctions on booking platforms such as RBP, which serves this region. Each product has a regulated reserve price. Short-term products cost more through a multiplier on the yearly price, and when demand exceeds the offer, an auction premium is added. Daily auctions close before the day-ahead gas market does, so a trader often has to commit to capacity before knowing the final spread.",
        ],
      },
    ],
    example: {
      title: "A daily tariff in €/MWh (illustrative figures)",
      steps: [
        "Yearly reserve price: 0.40 € per kWh/d of capacity per year",
        "Daily product with multiplier 1.5: 0.40 / 365 × 1.5 = 0.001644 € per kWh/d for one day",
        "Per MWh, if the booking is fully used: 0.001644 × 1,000 = 1.64 €/MWh",
        "If only half the booking flows, the cost per MWh doubles to 3.29 €/MWh",
      ],
      result: "One border crossing costs about 1.64 €/MWh in this example, before the other side's tariff and any premium.",
    },
    terms: [
      { term: "Bundled capacity", meaning: "Exit and entry at one border point sold as one product." },
      { term: "Interruptible", meaning: "Capacity the TSO may curtail; cheaper than firm." },
      { term: "Reserve price", meaning: "The regulated minimum price of a capacity product." },
      { term: "Auction premium", meaning: "The amount bid above the reserve price when capacity is scarce." },
    ],
    dashboard: {
      to: "/capacity",
      label: "Capacity Bookings",
      text: "The Capacity Bookings tab shows booked and available capacity at the Serbian border points.",
    },
  },
  {
    id: "ga06",
    part: "The Balkan market",
    title: "Nominations, Matching and Allocation",
    summary:
      "How shippers tell TSOs what they will flow, how both sides of a border are matched, and how metered flows become allocations.",
    minutes: 5,
    learn: [
      "Nominations and renominations",
      "Matching and the lesser rule",
      "Allocation versus physical flow",
      "Why today's data is provisional",
    ],
    sections: [
      {
        heading: "Nominations",
        paragraphs: [
          "Before each gas day, a shipper nominates the quantity it will put in or take out at each point where it holds capacity. The EU default deadline is 13:00 UTC on the day before. During the gas day, shippers can renominate, and changes take effect after a short lead time.",
        ],
      },
      {
        heading: "Matching",
        paragraphs: [
          "At a border, both TSOs receive nominations: one for the exit side and one for the entry side. They compare them for each pair of shippers. If the two do not agree, the lesser rule normally applies: the smaller quantity is confirmed. On a route with several borders, every leg must be matched, or gas is left stranded in a zone where you did not want it.",
        ],
      },
      {
        heading: "Allocation and physical flow",
        paragraphs: [
          "After the gas day, the metered physical flow is allocated to shippers. At most border points the allocation equals the confirmed nominations, and the TSO absorbs small measurement differences.",
          "Physical flow is what actually moved through the pipe. Allocations are the commercial quantities assigned to shippers. With commercial reverse flow the two can point in opposite directions, because opposite nominations net against each other.",
        ],
      },
    ],
    example: {
      title: "The lesser rule (illustrative figures)",
      steps: [
        "Shipper A nominates 1,000 MWh exit from Bulgaria at the border",
        "Its counterparty B nominates 900 MWh entry into Serbia at the same point",
        "The TSOs match the pair and apply the lesser rule",
      ],
      result: "900 MWh is confirmed on both sides; A must sell or rebalance the other 100 MWh in Bulgaria.",
    },
    terms: [
      { term: "Nomination", meaning: "A shipper's statement of what it will flow on the next gas day." },
      { term: "Renomination", meaning: "A change to a nomination during the gas day." },
      { term: "Lesser rule", meaning: "When matched nominations differ, the smaller quantity is confirmed." },
      { term: "Allocation", meaning: "The quantity assigned to a shipper after the gas day." },
    ],
    dashboard: {
      to: "/flows",
      label: "Flows",
      text: "This dashboard uses physical flows and allocations as actuals and shows today's renominations only as provisional.",
    },
  },
  {
    id: "ga07",
    part: "The Balkan market",
    title: "Balancing and Imbalance Settlement",
    summary:
      "How each shipper must balance its inputs and offtakes every gas day, how the TSO balances the system, and what an imbalance costs.",
    minutes: 5,
    learn: [
      "The daily balancing obligation",
      "Linepack and the TSO's balancing trades",
      "Marginal buy and sell prices",
      "Costing an imbalance",
    ],
    sections: [
      {
        heading: "Daily balance",
        paragraphs: [
          "Under the EU balancing rules, each shipper is responsible for balancing what it puts into a zone and what it takes out over each gas day. The difference is its imbalance: short if it took out more than it put in, long if it put in more.",
        ],
      },
      {
        heading: "How the TSO balances the system",
        paragraphs: [
          "Within the day, the network absorbs small differences in linepack, the gas stored by changing pipeline pressure. When the system as a whole is out of balance, the TSO buys or sells short-term standardised products, usually on the local exchange. Those trades can move the day's price, which is one reason regional spreads spike.",
        ],
      },
      {
        heading: "Imbalance prices",
        paragraphs: [
          "A short shipper pays the marginal buy price: the higher of the TSO's highest buy price that day and the hub's weighted average price plus a small adjustment. A long shipper receives the marginal sell price: the lower of the TSO's lowest sell price and the weighted average minus the small adjustment. Either way, being out of balance costs more than trading the gas yourself, which is the risk when a cross-border flow is curtailed.",
        ],
      },
    ],
    example: {
      title: "Settling a short position (illustrative figures)",
      steps: [
        "Weighted average price at the hub: 40.00 €/MWh; small adjustment 3%",
        "The TSO did not trade, so the marginal buy price is 40.00 × 1.03 = 41.20 €/MWh",
        "A shipper short by 500 MWh pays 500 × 41.20 = 20,600 €",
        "Buying the same gas at the hub would have cost 500 × 40.00 = 20,000 €",
      ],
      result: "Being short cost 600 € more than buying the gas in the market.",
    },
    terms: [
      { term: "Imbalance", meaning: "A shipper's inputs minus its offtakes over a gas day." },
      { term: "Linepack", meaning: "Gas held in the pipelines by their pressure." },
      { term: "Marginal buy price", meaning: "What a short shipper pays for its imbalance." },
      { term: "Small adjustment", meaning: "A margin on the hub average that makes imbalances cost more than trading." },
    ],
  },
  {
    id: "ga08",
    part: "The Balkan market",
    title: "Gas Storage",
    summary:
      "Why storage is filled in summer and emptied in winter, how fill level and deliverability work, and how the seasonal spread pays for it.",
    minutes: 5,
    learn: [
      "Injection and withdrawal seasons",
      "Working gas, fill level and deliverability",
      "EU fill targets",
      "The summer-winter spread",
    ],
    sections: [
      {
        heading: "The seasonal cycle",
        paragraphs: [
          "Demand for gas is much higher in winter than in summer because of heating, while supply is fairly steady. Storage bridges the gap: gas is injected in the warmer months and withdrawn in the colder ones.",
        ],
      },
      {
        heading: "Fill level and deliverability",
        paragraphs: [
          "Working gas is the gas that can actually be withdrawn. The fill level is working gas as a share of capacity. Deliverability, the maximum daily withdrawal, falls as the storage empties because the pressure in the reservoir drops. That is why a storage can look comfortable by volume late in winter and still be unable to cover a cold snap.",
          "After the 2022 supply crisis, EU rules set a target for filling storage before winter, initially 90% by 1 November, with some flexibility added in 2025. Storage data for most of Europe is published daily on GIE's AGSI platform.",
        ],
      },
      {
        heading: "Who pays for storage",
        paragraphs: [
          "A storage user buys gas for summer delivery and sells it for winter delivery. The difference between the two forward prices, the summer-winter spread, has to cover the storage capacity and the injection and withdrawal costs. When the spread is narrow, storage is hard to fill commercially.",
        ],
      },
    ],
    example: {
      title: "A storage trade (illustrative figures)",
      steps: [
        "Buy summer gas at 35.00 €/MWh and sell winter gas at 42.00 €/MWh: spread 7.00",
        "Storage capacity, injection and withdrawal costs: 4.00 €/MWh",
        "Margin: 7.00 − 4.00 = 3.00 €/MWh",
        "On 100 GWh (100,000 MWh): 300,000 €",
      ],
      result: "The trade earns 3.00 €/MWh only because the seasonal spread is wider than the storage cost.",
    },
    terms: [
      { term: "Working gas", meaning: "Gas in storage that can be withdrawn." },
      { term: "Fill level", meaning: "Working gas as a percentage of storage capacity." },
      { term: "Deliverability", meaning: "The maximum withdrawal rate; it falls as the storage empties." },
      { term: "Summer-winter spread", meaning: "Winter forward price minus summer forward price." },
    ],
    dashboard: {
      to: "/storage",
      label: "Gas Storage",
      text: "The Gas Storage tab shows fill levels from AGSI against earlier years.",
    },
  },
  // ---------------------------------------------------------------- Part 3: Trading the spread
  {
    id: "ga09",
    part: "Trading the HU–BG spread",
    title: "Arbitrage Economics: Routes, Costs and the No-Trade Band",
    summary:
      "When it pays to move gas between Bulgaria and Hungary, what the routes cost, and how to judge a capacity bid.",
    minutes: 7,
    learn: [
      "The CEEGEX − BGH spread and trade direction",
      "Every cost on the route through Serbia",
      "The no-arbitrage band and why spreads stay outside it",
      "A maximum capacity bid",
    ],
    sections: [
      {
        heading: "Spread and direction",
        paragraphs: [
          "Define the spread as the CEEGEX price minus the BGH price for the same gas day. A positive spread may make it worth moving gas from Bulgaria to Hungary; a negative spread may favour Hungary to Bulgaria. 'May', because the spread has to cover every cost of the route and the risks of executing it.",
        ],
      },
      {
        heading: "Route costs",
        paragraphs: [
          "Bulgaria to Hungary through Serbia needs exit from Bulgaria at Kireevo, entry and exit on Gastrans, and entry into Hungary at Kiskundorozsma 2, plus exchange and clearing fees on both sides, any fuel or commodity charges and the currency conversion of tariffs set in local currency. The reverse direction uses different, often interruptible, products with their own tariffs. Romania offers an alternative route with its own costs.",
          "Use incremental costs: capacity you have already paid for is sunk, so only the extra cost of using it counts for today's decision. Count the expected cost of interruption once, either in the cost or in a risk buffer, not both.",
        ],
      },
      {
        heading: "The no-arbitrage band",
        paragraphs: [
          "If the forward route costs C₁ and the reverse route costs C₂, traders have no reason to act while the spread stays between −C₂ and +C₁. Spreads can stay outside that band for days when capacity is full, only interruptible capacity is left, or nominations cannot be matched in time. A wide spread is a signal to check capacity, not proof that a trade is possible.",
        ],
      },
      {
        heading: "How much to bid for capacity",
        paragraphs: [
          "When capacity is auctioned, the most a trader should add on top of the reserve price is the expected spread minus the other transport costs, trading and balancing fees, a risk buffer and the margin it wants to keep. If that number is zero or negative, it should not bid.",
        ],
      },
    ],
    example: {
      title: "Checking a trade (illustrative figures)",
      steps: [
        "CEEGEX 42.00 €/MWh, BGH 38.50 €/MWh: spread +3.50",
        "Route Bulgaria → Serbia → Hungary, all tariffs and fees: 2.70 €/MWh",
        "Net margin: 3.50 − 2.70 = 0.80 €/MWh; on 24,000 MWh a day: 19,200 €",
        "Reverse direction (cost 2.00): −3.50 − 2.00 = −5.50 €/MWh, no trade",
        "Maximum bid if the expected spread were 6.00: 6.00 − 1.50 other transport − 0.30 fees − 0.70 risk − 1.00 margin = 2.50 €/MWh",
      ],
      result: "Bulgaria to Hungary pays 0.80 €/MWh before risk; Hungary to Bulgaria does not pay at all.",
    },
    terms: [
      { term: "Spread", meaning: "CEEGEX price minus BGH price for the same gas day." },
      { term: "Incremental cost", meaning: "The extra cost of one more MWh; sunk capacity costs are excluded." },
      { term: "No-arbitrage band", meaning: "The range of spreads in which no trade covers its costs." },
      { term: "Risk buffer", meaning: "An allowance for curtailment, imbalance and price moves." },
    ],
    dashboard: {
      to: "/arbitrage",
      label: "HU ↔ BG Arbitrage",
      text: "The Arbitrage tab applies this calculation every day with the current tariffs and exchange rates.",
    },
  },
  {
    id: "ga10",
    part: "Trading the HU–BG spread",
    title: "Spread Fundamentals and Price Drivers",
    summary:
      "What actually moves CEEGEX against BGH: supply corridors, weather, storage, flows, power demand and regulation, and how much each tends to matter.",
    minutes: 8,
    learn: [
      "Thinking in relative tightness: Hungary versus Bulgaria",
      "Supply drivers: TurkStream, Gastrans, southern gas, Romania",
      "Demand drivers: weather, power, exports to Ukraine",
      "What this dashboard's data says about the spread",
    ],
    sections: [
      {
        heading: "Relative tightness",
        paragraphs: [
          "The spread is about relative scarcity, not the price level. Anything that makes Hungary tighter than Bulgaria tends to widen it (CEEGEX up against BGH); anything that makes Bulgaria tighter narrows it or turns it negative. A rally in TTF lifts both hubs and need not change the spread at all.",
        ],
      },
      {
        heading: "Supply drivers",
        paragraphs: [
          "Gastrans forward flows to Hungary: a cut or outage leaves Hungary short of accessible gas and tends to widen the spread, while also reducing the commercial reverse capacity that HU→BG trades rely on. TurkStream volumes into Bulgaria: the effect depends on where the replacement gas comes from. More LNG or Azerbaijani gas reaching Bulgaria makes BGH cheaper and widens the spread; an IGB, TAP or Greek terminal outage narrows it. More Romanian gas flowing to Hungary narrows the spread, and more flowing to Bulgaria widens it. Higher imports into Hungary from Austria, Slovakia or Croatia narrow it.",
        ],
      },
      {
        heading: "Demand, storage and regulation",
        paragraphs: [
          "Weather: colder weather in Hungary than in Bulgaria widens the spread, and the reverse narrows it, so watch the difference in heating degree days, not each city on its own. Storage: high withdrawal headroom in Hungary caps Hungarian spikes, while low Chiren deliverability makes Bulgaria jumpy. Hungarian exports to Ukraine tighten Hungary. Gas-fired power demand on either side, holidays and weekends shift demand too. Bulgargaz's monthly regulated price and its procurement (LNG tenders, Azerbaijani volumes) shape the Bulgarian side.",
        ],
      },
      {
        heading: "What our own data shows",
        paragraphs: [
          "On this dashboard's 2024–2026 history the spread has a long-run average of about +4 €/MWh and pulls back towards it quickly, with a half-life of roughly four to five days. In a backtest, adding published ENTSOG flows and nominations at the border points improved 1- to 7-day forecasts by only a few percent at best: by the time flows are published, prices have usually priced them in. Fundamentals explain why the spread is where it is; they are less useful for predicting tomorrow's move than for spotting regime changes, such as an outage or a cold spell that shifts the spread's level for weeks.",
        ],
      },
    ],
    example: {
      title: "Reading a driver board (illustrative)",
      steps: [
        "Hungary forecast 3 °C colder than Bulgaria for the next week: widens",
        "Gastrans forward nominations down 15%: widens",
        "New LNG cargo arriving at Alexandroupolis: widens (BGH cheaper)",
        "Hungarian storage withdrawal headroom high: narrows",
      ],
      result: "Three of four drivers point to a wider spread; expect CEEGEX to gain on BGH unless capacity lets gas flow north.",
    },
    terms: [
      { term: "Relative tightness", meaning: "How short one market is compared with the other." },
      { term: "HDD", meaning: "Heating degree days: max(0, base − temperature), a measure of heating demand." },
      { term: "Withdrawal headroom", meaning: "How much more a storage could withdraw today." },
      { term: "Regime change", meaning: "A lasting shift in the spread's level, such as after an outage." },
    ],
    dashboard: {
      to: "/arbitrage",
      label: "HU ↔ BG Arbitrage",
      text: "The Arbitrage tab's forecast section lists the drivers its fundamentals model uses and how each one is pushing the spread.",
    },
  },
  {
    id: "ga11",
    part: "Trading the HU–BG spread",
    title: "Technical Analysis of the Spread",
    summary:
      "Moving averages, z-scores, Bollinger bands and RSI applied to the HU–BG spread, and when they mislead.",
    minutes: 6,
    learn: [
      "Moving averages and crossovers",
      "Z-score and Bollinger bands for mean reversion",
      "RSI for stretched moves",
      "When technical signals fail",
    ],
    sections: [
      {
        heading: "Why technicals suit a spread",
        paragraphs: [
          "A spread between two connected hubs is anchored by transport costs, so it tends to revert to a normal range instead of trending for ever. That makes mean-reversion tools more useful on the spread than on a single price.",
        ],
      },
      {
        heading: "Moving averages",
        paragraphs: [
          "A simple moving average (SMA) is the mean of the last n days; an exponential moving average (EMA) weights recent days more. The spread above its 20-day SMA suggests recent strength; the 20-day crossing above the 50-day suggests the level is shifting up. On a mean-reverting series, crossovers often come late, so use them to confirm a regime change rather than to time entries.",
        ],
      },
      {
        heading: "Z-score and Bollinger bands",
        paragraphs: [
          "The z-score is the spread's distance from its rolling mean in standard deviations: (spread − mean) / standard deviation. Bollinger bands draw the mean ± 2 standard deviations. A spread outside the bands, or a z-score beyond ±2, is unusually stretched and has historically tended to pull back, unless something real has changed.",
        ],
      },
      {
        heading: "RSI and the limits",
        paragraphs: [
          "The relative strength index (RSI) compares recent gains with recent losses on a 0–100 scale; above 70 suggests a stretched rise and below 30 a stretched fall. All these tools assume the past range still applies. They fail exactly when fundamentals shift: a pipeline outage, a capacity cut or a cold spell can push the spread to a new level and keep it there. Always check the driver board and capacity before trading a technical signal.",
        ],
      },
    ],
    example: {
      title: "A z-score signal (illustrative figures)",
      steps: [
        "Today's spread: −4.00 €/MWh",
        "30-day mean: +2.00 €/MWh; 30-day standard deviation: 2.50 €/MWh",
        "z = (−4.00 − 2.00) / 2.50 = −2.4",
      ],
      result:
        "The spread is 2.4 standard deviations below normal: stretched, with a likely pull-back towards +2, unless a fundamental change explains it.",
    },
    terms: [
      { term: "SMA / EMA", meaning: "Simple and exponential moving averages." },
      { term: "Z-score", meaning: "Distance from the rolling mean in standard deviations." },
      { term: "Bollinger bands", meaning: "Rolling mean ± 2 standard deviations." },
      { term: "RSI", meaning: "Relative strength index, 0–100; above 70 stretched up, below 30 stretched down." },
    ],
    dashboard: {
      to: "/arbitrage",
      label: "HU ↔ BG Arbitrage",
      text: "The Arbitrage tab computes these signals on the spread and both hubs, with a combined technical score.",
    },
  },
  {
    id: "ga12",
    part: "Trading the HU–BG spread",
    title: "Forecasting the Spread",
    summary:
      "The random-walk benchmark, mean reversion, trend and fundamentals models, how a backtest weights them, and how to read a forecast band.",
    minutes: 7,
    learn: [
      "Why every forecast is judged against the random walk",
      "Mean reversion and its half-life",
      "Ensembles weighted by backtest errors",
      "Reading an 80% band and an opening probability",
    ],
    sections: [
      {
        heading: "The benchmark",
        paragraphs: [
          "The random walk says tomorrow's spread equals today's. It is surprisingly hard to beat for short horizons, so every model must be scored against it on days it has not seen. A model is only worth using if its error is lower than the random walk's in such an out-of-sample backtest.",
        ],
      },
      {
        heading: "The models",
        paragraphs: [
          "Mean reversion, an AR(1) model, pulls the spread back towards its long-run mean at a fitted speed: next = mean + φ × (today − mean). The half-life, ln(0.5)/ln(φ), says how many days it takes to close half the gap. A damped trend model follows recent momentum but lets it fade. A fundamentals model regresses the spread on yesterday's value and drivers such as weather differences and storage.",
          "This dashboard runs all four, backtests each over recent days and combines them with weights inversely related to their errors, so the models that have been more accurate lately count for more. With too little history the backtest cannot score anything and the random walk takes all the weight, which shows up as a flat forecast.",
        ],
      },
      {
        heading: "Bands and probabilities",
        paragraphs: [
          "The 80% band is the range the spread should fall in four times out of five, based on the ensemble's own past errors. It widens with the horizon. Comparing the band with each route's cost gives the probability that the route opens: the chance the spread clears the transport cost. A median above the cost with a band reaching far below it is a weak signal; a whole band above the cost is a strong one.",
        ],
      },
    ],
    example: {
      title: "One step of mean reversion (from this dashboard's fitted values)",
      steps: [
        "Long-run mean 4.03 €/MWh, persistence φ = 0.855, today's spread −4.04",
        "Tomorrow: 4.03 + 0.855 × (−4.04 − 4.03) = 4.03 − 6.90 = −2.87",
        "Half-life: ln(0.5) / ln(0.855) ≈ 4.4 days",
      ],
      result: "The model expects the spread to recover about 1.2 €/MWh tomorrow and half of the gap to the mean in about four days.",
    },
    terms: [
      { term: "Random walk", meaning: "Forecast that tomorrow equals today; the benchmark." },
      { term: "AR(1)", meaning: "A model where today's deviation from the mean shrinks by a fixed factor each day." },
      { term: "Half-life", meaning: "Days needed to close half the gap to the mean." },
      { term: "Backtest", meaning: "Scoring a model on past days using only data available before each day." },
    ],
    dashboard: {
      to: "/arbitrage",
      label: "HU ↔ BG Arbitrage",
      text: "The Arbitrage tab shows the 14-day ensemble forecast, each model's backtest score and the daily opening probabilities.",
    },
  },
  {
    id: "ga13",
    part: "Trading the HU–BG spread",
    title: "Catching the Spread: A Daily Playbook",
    summary:
      "A step-by-step routine for deciding, booking, trading and nominating a HU–BG spread trade, and the risks to manage.",
    minutes: 7,
    learn: [
      "A morning checklist for the spread",
      "Executing both legs and the capacity",
      "Sizing and risk limits",
      "Reviewing trades afterwards",
    ],
    sections: [
      {
        heading: "1. Read the market",
        paragraphs: [
          "Check today's CEEGEX and BGH day-ahead prices and their traded volumes; a thin market can show a spread you cannot trade at. Compare the spread with each route's cost: is it outside the no-arbitrage band? Look at the forecast band, the opening probability for the next days, the technical signals (z-score, bands) and the driver board.",
        ],
      },
      {
        heading: "2. Check that the trade can be executed",
        paragraphs: [
          "Is firm capacity available on every leg, or only interruptible or commercial reverse? When do the daily capacity auctions and the nomination deadline close? Do you have balancing positions and exchange access in both countries? Are tariffs and exchange rates current? If any answer is no, the opportunity is indicative only.",
        ],
      },
      {
        heading: "3. Execute",
        paragraphs: [
          "For Bulgaria to Hungary: book the daily capacity, buy day-ahead on BGH, sell day-ahead on CEEGEX, and nominate every leg so that both sides of each border match. Doing the two exchange legs close together limits the risk that one price moves before the other is done. Size the volume to the smallest of the available capacity, the liquidity you can trade without moving the price and your credit and risk limits.",
        ],
      },
      {
        heading: "4. Manage the risks and review",
        paragraphs: [
          "The main risks are curtailment of interruptible capacity, mismatched nominations leaving you long in one zone and short in the other, imbalance charges, prices moving between the legs, and currency moves on tariffs. Decide in advance how you will close an unbalanced position. Afterwards, compare the realised margin with the expected one and with what the forecast said, so you learn which signals deserve trust.",
        ],
      },
    ],
    example: {
      title: "A day's decision (illustrative figures)",
      steps: [
        "Spread +4.80 €/MWh; forward route cost 2.70; z-score +1.9",
        "Forecast median for tomorrow +4.20, 80% band +2.10 to +6.30, opening probability 85%",
        "Firm capacity available: 15 GWh/d; liquidity to trade on both sides: about 10 GWh",
        "Trade 10 GWh: expected margin (4.80 − 2.70) × 10,000 MWh = 21,000 €",
      ],
      result:
        "A good trade: wide spread, most of the band above the cost and firm capacity. It is sized to liquidity, not to capacity.",
    },
    terms: [
      { term: "Leg", meaning: "One part of a trade: a buy, a sell or a capacity booking." },
      { term: "Execution risk", meaning: "The chance that one leg fills and the other does not, or at a worse price." },
      { term: "Indicative opportunity", meaning: "A spread that looks profitable but cannot be executed yet." },
      { term: "Sizing", meaning: "Choosing volume from the tightest of capacity, liquidity and risk limits." },
    ],
    dashboard: {
      to: "/arbitrage",
      label: "HU ↔ BG Arbitrage",
      text: "The Arbitrage tab puts this checklist's market, cost, forecast and signal checks on one page.",
    },
  },
];

export const ACADEMY_LESSONS: AcademyLesson[] = LESSONS.map((l, i) => ({ ...l, number: i + 1 }));

export const COURSE_MINUTES = ACADEMY_LESSONS.reduce((s, l) => s + l.minutes, 0);
