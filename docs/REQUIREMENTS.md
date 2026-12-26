# Requirements and design

Each part answers the same questions: **what** it is, **why** it exists, **how** it works, **where** the code is, **what is different** from existing wallets, and **how it can fail**.

Comparisons use public sources from December 2026. "Not found" means a search did not turn it up. It does not prove that a wallet lacks the feature.

## Who it is for

| Person | Need |
| --- | --- |
| Customer | Pay quickly, and get out of a mistake or a scam |
| Parent or first-time user | Help from someone they trust before a large transfer |
| Agent | Move cash in and out of wallets |
| Shop | Get paid and know when the money is really theirs |
| Admin | Decide reports fairly and prove that the books are right |

## What the research says

| Finding | Source | What follows |
| --- | --- | --- |
| About 1 in 10 of 7,279 surveyed users were victims of fraud. 56% of those cases involved a leaked PIN or impersonation. | [Daily Star on a PRI survey, 2022](https://www.thedailystar.net/node/2994376) | A correct PIN is not proof that a payment is wanted |
| Fraud over wallets, cheques and cards cost Tk 92.60 crore in 2025. 10.7% was recovered. | [Daily Observer, 2026](https://observerbd.com/news/590829) | Act before the money leaves |
| bKash asks users to check a number that is not saved. | [TBS, 2024](https://www.tbsnews.net/economy/corporates/bkash-send-money-now-more-secure-accurate-831161) | A reminder exists. A way to take the money back is missing |
| India's central bank proposed a one-hour delay above Rs 10,000, approval by a trusted person, and kill switches. | [Yahoo Finance, 2026](https://finance.yahoo.com/economy/policy/articles/indian-central-bank-proposes-transaction-070430526.html) | Regulators are looking at the same ideas |
| Singapore's large banks hold or reject transfers for 24 hours when over half of an account is being emptied. | [ABS, 2025](https://abs.org.sg/docs/library/banks-to-launch-enhanced-safeguards-from-15-oct-2025-to-better-protect-accounts_.pdf) | Banks already use holds in practice |

The ideas are not new in the world. The contribution here is combining them for a phone-number wallet, and closing the ways around them.

## 1. Ledger

- **What:** Every movement of money is a journal entry whose parts sum to zero.
- **Why:** A wallet that loses or invents one taka cannot be trusted, whatever else it does.
- **How:** Amounts are whole paisa. Balances change only through a trigger on postings. The database rejects unbalanced entries, overdrafts, and any edit to history.
- **Where:** [`migrations/001_init.sql`](../migrations/001_init.sql), [`src/core/ledger.ts`](../src/core/ledger.ts)
- **What is different:** The admin page recounts the whole ledger from history and shows the result.
- **How it can fail:** A database owner can still disable triggers. The recount would show the difference unless they also rewrite history.

## 2. Accounts, PIN and devices

- **What:** Sign-in with a phone number and a 5-digit PIN. The first device is trusted. A new one is not for 72 hours, unless it is approved on a trusted device or signs in with a passkey.
- **Why:** Scammers mostly get the PIN itself, so a PIN from an unknown device needs more care.
- **How:** scrypt with a secret outside the database, a lock after 5 wrong tries, and hashed session tokens. Guesses from unknown devices are counted apart, so they do not lock the owner out. With a passkey on the account, a new device needs it as well as the PIN. On a new device every Send Money is held for 24 hours, and payments that cannot be undone are limited to Tk 1,000 a day.
- **Where:** [`src/core/auth.ts`](../src/core/auth.ts), [`src/core/passkeys.ts`](../src/core/passkeys.ts)
- **What is different:** A stolen PIN alone is not enough to empty the wallet at once.
- **How it can fail:** A thief who has the unlocked phone and the PIN is on a trusted device. Panic Lock is the answer there. A new device that the owner ignores for 72 hours becomes trusted. Losing every device and passkey has no recovery here.

## 3. Send Money with Safe Send

- **What:** A check before sending, then either instant arrival or a hold that the sender can cancel.
- **Why:** Scams depend on hurry. A pause lets the feeling pass or a relative call back.
- **How:** Eight plain rules add points: new device, new recipient, far more than ever sent to them, unusually large amount, most of the balance, recipient account under a week old, many first-time senders, and several reports. 50 points means 30 minutes, 90 means 120. Amounts to all unknown people are added up over 24 hours, and a person counts as known only a day after the first payment. Totals under Tk 500 stay instant unless the device is new or several people reported the account.
- **Where:** [`src/core/risk.ts`](../src/core/risk.ts), [`src/core/transfers.ts`](../src/core/transfers.ts)
- **What is different:** An in-app way to undo a transfer to a registered number was not found for bKash or Nagad. ThamoPay also shows the reason for each hold.
- **How it can fail:** A victim who still believes the story will simply wait. A buyer could show a held transfer to a seller and then cancel, so the recipient's screen says clearly that the money is not theirs yet.

## 4. Trusted Person

- **What:** A chosen person approves Send Money once the 24-hour total goes over a limit.
- **Why:** The person being tricked is the worst placed to notice it. Someone outside the call can.
- **How:** Money is reserved, then approved, rejected, or returned after 24 hours. Approval does not skip the risk hold. Nobody can approve a transfer to themselves: those get the long hold instead. Cash-out, shops and bills are blocked above the limit, so they are not a way around it.
- **Where:** [`src/core/guardians.ts`](../src/core/guardians.ts)
- **What is different:** Not found in bKash or Nagad. Removal takes 24 hours, which closes the obvious trick of telling the victim to remove the person first.
- **How it can fail:** The trusted person may approve without thinking, or be the scammer. They can never see the balance or move money.

## 5. Fair Dispute

- **What:** Report a completed transfer within 24 hours as a wrong number or a scam.
- **Why:** With today's wallets this means calling support. Meanwhile the money can be spent.
- **How:** The disputed amount is frozen, or what is left of it. The recipient gives it back or objects, and an admin decides objections. Money the recipient moved to savings, to a waiting transfer, or receives later counts too. Giving back needs the full amount. Reports against two people at most can be open, and three dismissed ones in 90 days block new reports.
- **Where:** [`src/core/disputes.ts`](../src/core/disputes.ts)
- **What is different:** The rest of the recipient's wallet keeps working, so a false report cannot shut anyone down.
- **How it can fail:** Money that already reached someone else cannot be frozen. A report stays open until an admin decides, because there is no deadline yet.

## 6. Panic Lock

- **What:** One tap stops all outgoing money and returns every transfer that is still waiting.
- **Why:** In an emergency nobody should have to find a helpline number.
- **How:** Locking needs no PIN. Unlocking needs the PIN and 12 hours, or the PIN and a trusted person who was active a day before the lock.
- **Where:** [`src/core/panic.ts`](../src/core/panic.ts)
- **What is different:** It also pulls back money that is on its way, not only future payments.
- **How it can fail:** Someone holding an unlocked phone could lock the account as a nuisance. No money is lost.

## 7. Cash-in, cash-out, shops and bills

- **What:** The everyday payments around the wallet.
- **Why:** Protection is useless in a wallet that cannot do the normal things.
- **How:** All four use one function with the same checks for limits, new devices, the trusted person and Panic Lock. The shop QR code is an ordinary link, so any phone camera opens it and the app needs no camera permission.
- **Where:** `payNow` in [`src/core/transfers.ts`](../src/core/transfers.ts)
- **What is different:** Not much, on purpose. These are instant and final, which is why the limits on them are stricter.
- **How it can fail:** Billers are simulated. An agent and a customer can still disagree about the cash itself.

## 8. Delivery Pay

- **What:** The buyer pays, the wallet keeps the money, and the shop gets it after the parcel arrives.
- **Why:** Fake Facebook shops [ask for an advance and then disappear](https://bdnews24.com/business/opbovht6lk). Honest small shops lose too, when nobody trusts them.
- **How:** Reserved, shipped, received. No shipping in 3 days returns the money. Silence after shipping pays the shop after 7 days. A reported problem stops the payment until an admin decides.
- **Where:** [`src/core/delivery.ts`](../src/core/delivery.ts)
- **What is different:** Buyer protection of this kind was not found for bKash, Nagad or Rocket.
- **How it can fail:** The app cannot see inside a parcel. The admin has only the tracking number and what both sides say.

## 9. Locked savings

- **What:** A second balance that takes 24 hours to leave.
- **Why:** A caller who creates panic, or a thief with the PIN, works in minutes.
- **How:** Taking money out needs a trusted device and the PIN, sends an alert, and can be cancelled. Panic Lock cancels it too.
- **Where:** [`src/core/savings.ts`](../src/core/savings.ts)
- **What is different:** bKash offers savings products through partners. A plain balance with a delayed exit was not found.
- **How it can fail:** It pays no interest, and a real emergency also has to wait a day.

## What this does not solve

- **Licence:** Real money would need approval from Bangladesh Bank, identity checks and reporting duties. None of that is here.
- **Identity:** Phone numbers are not verified, since no SMS is sent.
- **Notifications:** A trusted person sees a request only when the app is open.
- **Tuning:** The rules and limits have not been tested on real fraud or with real users.
- **Abuse limits:** Sign-in limits per network address work only behind a proxy that reports the address. Someone can still block sign-in from new devices for a number by guessing wrong.
- **Language:** The app is in English only. A Bangla version matters for the people it is meant to protect.
