# Empire Rush — coherent economy redesign contract

## Non-negotiable clock

The accelerated calendar remains **one real hour = one completed game day**. A game month is 30 game-days, quarter 90, and year 360. Passive operating income, production, upkeep, interest, taxes, investor shares, and automatic EMI are scheduled only by the existing hourly game-day settlement. A manual action must never call or simulate a whole hourly settlement.

## Posting and exactly-once rules

- A player-triggered action (manual sale, purchase, transfer, manual EMI, registration) is one atomic transaction: validate the complete input and funds, update the relevant state once, and append a stable-ID ledger record in the same save snapshot.
- Cash proceeds and sale state are immediate. Taxes and investor profit-share on realized manual business profit may remain in the next scheduled game-day settlement, but the UI/ledger must say this plainly; a receipt must not imply that the whole hourly settlement ran.
- Hourly settlement is keyed to the last completed settlement timestamp/game-day and guarded synchronously against React effect replay. Only its scheduler advances the calendar or runs scheduled obligations.
- Retry/reload may replay an uncommitted transaction, but stable transaction IDs and save-journal recovery must prevent duplicate committed effects. Never infer an old transaction from current balances.

## Company valuation vocabulary

One pure deterministic valuation function is the only source for portfolio display, bank underwriting, and new IPO offers. It returns a transparent breakdown:

- **Operating value** = max(0, normalized operating net per game-day) × 360 × the published sector multiple.
- **Tangible operating assets** use current saved asset counts/inventory and declared schedule values, excluding cash and debt.
- **Enterprise value (EV)** = operating value + tangible operating assets. No historical contributed-capital field is added a second time.
- **Company equity value** = max(0, EV + assigned company treasury − debt assigned to that company).
- **Founder cost basis / legacy unclassified capital** is shown separately and is not treated as additional cash or tangible assets unless the save contains a specific asset or balance proving it.
- The valuation card explains its inputs and assumptions. IPO/listing contract terms already saved remain historical facts; a new formula must not rewrite an existing listing's issue price, issued shares, proceeds, or loan terms.

## Accounts and loans

- Founder checking, savings, and legacy unassigned business checking remain distinct.
- Each newly registered/owned company may have a company-keyed treasury. A new company loan credits **net proceeds after the disclosed origination fee** to that company's treasury. The treasury is not silently merged into founder checking.
- Moving cash between founder checking and a named company treasury requires an explicit transfer with equal-and-opposite ledger legs. Existing unassigned checking stays unassigned; legacy loans with a null borrower are not attached to a guessed company.
- Scheduled EMI for a company loan draws only on that borrower's treasury. Legacy/null-borrower loans retain their legacy founder-checking route. One loan's shortage never blocks another loan's affordable installment.

## EMI policy

A shared installment-aware operation powers scheduled, manual, custom-amount, and payoff payments. Interest is applied before principal; a custom amount may be smaller than the scheduled payment and the remaining balance stays visible. A due installment is identified by its saved due game-day and is processed at most once automatically. A shortage is recorded once for that due installment, not on every daily retry. Manual payments update the same installment state. Existing APR, original principal, term, and repayment history are preserved by additive migration.

## Business registration

Registration is a single confirmation transaction. Before confirmation the player sees the company name, legal structure, any actual filing fee, acquisition/charter price, what opening assets/licences/capital are included, and the resulting account/ownership. The quoted total must equal the one amount debited. Existing acquired businesses remain owned and are never charged a second registration fee. Generic and specialized routes honor the same unlock requirements, while already-owned specialist businesses remain accessible.

## Lifestyle and rebirth

Collection prestige is a separate, visible owned-item score; rebirth prestige level stays separate and retains its tap bonus. Lifestyle purchases increase personal net worth at their listed value and incur their listed upkeep, but do not generate business income. The UI must state exactly what collection prestige changes (score/rank milestones only unless an additional effect is actually implemented). Rebirth may reset the active business run only after explicit confirmation; owned lifestyle items, saved bank accounts/loan contracts, and permanent progression are preserved unless a distinct destructive rule is explicitly presented and accepted.

## UI/performance acceptance

Shared bottom-navigation clearance must be derived from the same navigation contract. Header company names must truncate gracefully without squeezing money/date controls. Registration sheets must remain scrollable and keyboard-safe on small displays. Market-tick timers must not restart every second because a clock value changes. Validation includes save-reload, exact account reconciliation, all valuation families, EMI boundaries/retry behavior, registration, lifestyle/rebirth persistence, render smoke, and multiple viewport sizes. Device geometry or runtime behavior is not claimed unless tested on an actual Android device/emulator.