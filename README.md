# MyCash

A mobile wallet that gives people time to stop a scam. Risky transfers wait and can be cancelled. Normal ones stay instant.

Built with Next.js, TypeScript and PostgreSQL, on a double-entry ledger that the database itself protects.

> Portfolio project with demo money. It is not a licensed financial service and is not connected to any bank or wallet.

![Landing page with demo accounts](docs/images/landing.png)

| A daughter gets asked to approve | The sender is warned first | The money waits and can come back |
| --- | --- | --- |
| ![Approval request with warning signs](docs/images/approval.png) | ![Risk check before sending](docs/images/risk-check.png) | ![Transfer on hold with a cancel button](docs/images/on-hold.png) |

## The problem

- A 2022 survey of 7,279 mobile wallet users in Bangladesh found that [about one in ten had been a victim of fraud](https://www.thedailystar.net/node/2994376).
- In 2025, fraud over wallets, cheques and cards in Bangladesh caused [losses of Tk 92.60 crore, and only 10.7% was recovered](https://observerbd.com/news/590829).

Money that has left is hard to get back, so MyCash acts before it leaves.

## What it does

| Feature | What happens |
| --- | --- |
| **Safe Send** | Unusual transfers are held for 30 or 120 minutes. The sender sees why and can cancel. The recipient sees that the money is not theirs yet. |
| **Trusted Person** | Someone you choose approves transfers above your limit. Removing them takes 24 hours, so a scammer on the phone cannot rush you into it. |
| **Fair Dispute** | Report a wrong transfer within 24 hours. Only that amount is frozen, never the whole wallet. |
| **Panic Lock** | One tap blocks all outgoing money and returns every transfer that is still waiting. |

It also has the everyday parts: registration, Send Money, cash-in and cash-out through agents, shop payments by QR code, bills, history, and an admin view.

[docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) explains the what, why, how and where of every part, how it compares with existing wallets, and where it can still fail.

## Run it

You need Node.js 22.18 or newer and PostgreSQL 16 or newer installed. Docker is not needed.

```bash
npm install
npm run demo
```

Open http://localhost:3000 and pick a demo account. The demo starts its own PostgreSQL on a local port, fills it with fictional people, and removes the old demo data each time it starts. If PostgreSQL is not found, set `PG_BIN` to its `bin` folder.

**A two-minute tour**

1. Sign in as **Nadia**. Her mother is being tricked by a fake prize office, and Nadia sees the warning signs. Reject it.
2. Send Tk 6,000 to `01700000007`. It goes on hold. Cancel it.
3. Send Tk 250 to `01700000006`. It arrives at once, because Nadia has paid him before.
4. Sign in as **Admin** to decide the reports and see the ledger check.

## How it works

```mermaid
flowchart LR
  UI["Web app<br/>src/app"] --> A["Server actions<br/>validate input, src/server"]
  A --> C["Core<br/>transfers, guardians,<br/>disputes, panic lock"]
  C --> R["Risk rules<br/>no I/O"]
  C --> L["Ledger<br/>one function writes money"]
  L --> D[("PostgreSQL<br/>balance, overdraft and<br/>append-only rules")]
  J["Scheduler<br/>/api/settle"] --> C
```

```mermaid
stateDiagram-v2
  [*] --> completed: low risk
  [*] --> held: risky
  [*] --> awaiting_guardian: over the trusted person limit
  awaiting_guardian --> held: approved, still risky
  awaiting_guardian --> completed: approved
  awaiting_guardian --> rejected: rejected
  awaiting_guardian --> expired: no answer in 24 hours
  awaiting_guardian --> cancelled: sender cancels
  held --> completed: waiting time is over
  held --> cancelled: sender cancels or Panic Lock
```

Engineering choices worth a look:

- **The database guards the money.** Balances change only through ledger postings. A trigger rejects any entry that does not sum to zero, a constraint rejects overdrafts, and history cannot be updated or deleted. See [`migrations/001_init.sql`](migrations/001_init.sql).
- **No double spending and no double payment.** Every operation locks the people involved in the same order, so opposite transfers queue instead of deadlocking. Each request carries an idempotency key, so a double tap pays once.
- **PINs are treated as weak.** A 5-digit PIN has only 100,000 values, so hashes use scrypt plus a secret kept outside the database, and parallel guesses are counted one by one.
- **Risk rules, not a black box.** There is no real fraud data to train on, and people deserve a reason when their money is held. See [`src/core/risk.ts`](src/core/risk.ts).

## Tests

```bash
npm run typecheck
npm test
npm run build && npm run test:e2e   # first time: npx playwright install chromium
```

- **44 tests of the core** run against a real PostgreSQL, not a mock. They cover parallel sends, cancel racing against settlement, parallel PIN guessing, ways around each protection, and 500 random operations followed by a full recount of the ledger.
- **6 browser tests** follow complete stories through the built app, including the scam that gets rejected.

## Known limits

- Phone numbers are not verified, because the demo sends no SMS. Notifications appear only inside the app.
- Risk scores and limits are design choices. They have not been tuned on real fraud data, so this project makes no claim about how much fraud it would stop.
- Holding money also delays some honest transfers.
- Anyone who knows a phone number can lock its PIN for 15 minutes by guessing wrong. Sign-in has no limit per network address yet.

The full list is in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md#what-this-does-not-solve).

## From 2023 to now

MyCash began in 2023 as a 517-line C++ console program. It is kept in [`legacy/`](legacy/). Rebuilding it meant fixing what that version taught: a negative amount could pull money out of another account, history always showed the first user, and all data disappeared on exit.

## Author

**Shoaib Bin Rashid**: [GitHub](https://github.com/Shoaib-Bin-Rashid), [LinkedIn](https://www.linkedin.com/in/shoaib-bin-rashid)

[MIT License](LICENSE)
