# ThamoPay

"Thamo" means "stop" in Bangla. A mobile wallet that gives people time to stop a scam. Risky transfers wait and can be cancelled. Normal ones stay instant.

Built with Next.js, TypeScript and PostgreSQL, on a double-entry ledger that the database itself protects.

> Portfolio project with demo money. It is not a licensed financial service and is not connected to any bank or wallet.

![Landing page with demo accounts](docs/images/landing.png)

| A daughter gets asked to approve | The sender is warned first | The money waits and can come back |
| --- | --- | --- |
| ![Approval request with warning signs](docs/images/approval.png) | ![Risk check before sending](docs/images/risk-check.png) | ![Transfer on hold with a cancel button](docs/images/on-hold.png) |

| Online shops get paid after delivery | Money that nobody can rush out | One look at everything |
| --- | --- | --- |
| ![Order that was shipped but not paid out yet](docs/images/delivery-shipped.png) | ![Savings with a 24-hour exit](docs/images/savings.png) | ![Home screen](docs/images/home.png) |

## The problem

- A 2022 survey of 7,279 mobile wallet users in Bangladesh found that [about one in ten had been a victim of fraud](https://www.thedailystar.net/node/2994376).
- In 2025, fraud over wallets, cheques and cards in Bangladesh caused [losses of Tk 92.60 crore, and only 10.7% was recovered](https://observerbd.com/news/590829).

Money that has left is hard to get back, so ThamoPay acts before it leaves.

## What it does

| Feature | What happens |
| --- | --- |
| **Safe Send** | Unusual transfers are held for 30 or 120 minutes, or 24 hours from a new device. The sender sees why and can cancel. The recipient sees that the money is not theirs yet. |
| **Delivery Pay** | Pay an online shop without the risk of an advance. The shop is paid when the buyer confirms the parcel, or 7 days after shipping. No shipping in 3 days means a refund. |
| **Passkey** | Once added, a stolen PIN does not open the account on another phone. |
| **Locked savings** | Putting money in is instant. Taking it out needs 24 hours and can be cancelled. |
| **Trusted Person** | Someone you choose approves transfers above your limit. Removing them takes 24 hours, so a scammer on the phone cannot rush you into it. |
| **Fair Dispute** | Report a wrong transfer within 24 hours. Only that amount is frozen, even if it was moved to savings or a waiting transfer. |
| **Panic Lock** | One tap blocks all outgoing money and returns every transfer that is still waiting. |

It also has the everyday parts: registration, Send Money, cash-in and cash-out through agents, shop payments by QR code, bills, history with a CSV statement, alerts, device control, and an admin view.

[docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) explains the what, why, how and where of every part, how it compares with existing wallets, and where it can still fail. [docs/SECURITY_QA.md](docs/SECURITY_QA.md) lists every attack that was tried, the fix, and the test that guards it.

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
4. Open the Tk 1,850 order in Nadia's activity and confirm the delivery, or report a problem.
5. Sign in as **Admin** to decide the reports and see the ledger check.

## How it works

```mermaid
flowchart LR
  UI["Web app<br/>src/app"] --> A["Server actions<br/>validate input, src/server"]
  A --> C["Core<br/>transfers, guardians,<br/>disputes, panic lock"]
  C --> R["Risk rules<br/>no I/O"]
  C --> L["Ledger<br/>one function writes money"]
  L --> D[("PostgreSQL<br/>balance, overdraft and<br/>append-only rules")]
  J["Timer in the server<br/>every minute"] --> C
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

- **The database guards the money.** Balances change only through ledger postings. Triggers reject direct edits and any entry that does not sum to zero, a constraint rejects overdrafts, and history cannot be updated or deleted. See [`migrations/001_init.sql`](migrations/001_init.sql).
- **No double spending and no double payment.** Every operation locks the people involved in the same order, so opposite transfers queue. Each request carries an idempotency key, so a double tap pays once.
- **PINs are treated as weak.** A 5-digit PIN has only 100,000 values, so hashes use scrypt plus a secret kept outside the database, parallel guesses are counted one by one, and a passkey can be added on top.
- **Risk rules, not a black box.** There is no real fraud data to train on, and people deserve a reason when their money is held. See [`src/core/risk.ts`](src/core/risk.ts).

## Tests

```bash
npm run typecheck
npm test
npm run build && npm run test:e2e   # first time: npx playwright install chromium
```

- **76 tests of the core** run against a real PostgreSQL, not a mock. They cover parallel sends, cancel racing against settlement, parallel PIN guessing, one test for each attack in the security review, and 500 random operations followed by a full recount of the ledger.
- **11 browser tests** follow complete stories through the built app, including a rejected scam and a stolen PIN that fails without the passkey.

## Known limits

- Phone numbers are not verified, because the demo sends no SMS. Notifications appear only inside the app.
- Risk scores and limits are design choices. They have not been tuned on real fraud data, so this project makes no claim about how much fraud it would stop.
- Holding money also delays some honest transfers.
- There is no account recovery. Someone who loses every trusted device and passkey needs a process this demo does not have.
- The security review was not an independent penetration test.

The full list is in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md#what-this-does-not-solve).

## From 2023 to now

It began in 2023 as MyCash, a 517-line C++ console program. It is kept in [`legacy/`](legacy/). Rebuilding it meant fixing what that version taught: a negative amount could pull money out of another account, history always showed the first user, and all data disappeared on exit.

## Author

**Shoaib Bin Rashid**: [GitHub](https://github.com/Shoaib-Bin-Rashid), [LinkedIn](https://www.linkedin.com/in/shoaib-bin-rashid)

[MIT License](LICENSE)
