# Security QA

In December 2026 the first version went through an adversarial review: 22 attack scripts and one browser script against a copy of the app. No way was found to create, destroy or double-spend money, but several protections could be walked around. This page lists what was found, what changed, and the test that now guards it.

The IDs are the names of the tests in [`tests/unit/attacks.test.ts`](../tests/unit/attacks.test.ts). "Browser" means [`tests/e2e/wallet.spec.ts`](../tests/e2e/wallet.spec.ts).

## High

| Attack that worked before | What stops it now | Test |
| --- | --- | --- |
| A thief with the PIN invited a friend as trusted person and skipped the 12-hour unlock wait | No invitations from new devices or during a lock. Only someone trusted for 24 hours before the lock can unlock early | A1 |
| A thief changed the PIN from a new device and locked the owner out | Only a trusted device can change the PIN or remove devices. The owner gets an alert and can remove the thief. Sends from new devices wait 24 hours | A2 |
| Sending Tk 1 first switched off the hold on Tk 50,000 | A person counts as known only after 24 hours, and an amount far above what was paid before is still checked | B1 |
| Ten smaller sends to ten accounts avoided the hold | The 24-hour total to all unknown people counts | B2 |
| A scammer moved money away, then closed the report by "giving back" nothing | Reports also reach waiting transfers, savings and later income. Giving back closes a report only with the full amount | B3, B4 |

## Medium

| Problem | What stops it now | Test |
| --- | --- | --- |
| Two throwaway accounts could brand an honest person as a scammer | Only scam reports of Tk 100 or more from accounts older than a week count, and not after the money was given back | C1 |
| Cancelled transfers worked as free messages | Notes stay hidden until the money arrives. After five cancelled transfers a day, new ones are refused | C2 |
| Paying again with the Back button showed the old receipt and did not pay | Each visit to the form is a new payment. A real repeat says so | Browser |
| An invitation showed the full name behind any number | Names stay masked until the person accepts, and lookups are limited | C3, C5 |
| A victim could report only two payments to one scammer | The limit counts people, not payments | B6 |
| Wrong PIN guesses by a stranger locked the owner out and showed which numbers exist | Guesses from unknown devices are counted apart, and every failure looks the same | A5 |
| Many PIN checks on one account stalled the database | The slow hash runs without a lock or a connection | D5 |
| Shop and cash-out payments did not show the receiver's name | A check step with the name comes first | Browser |

## Low

| Problem | What stops it now | Test |
| --- | --- | --- |
| Rare deadlock when a guardian decided and sent money at once | Weaker row locks that do not clash with related inserts | D4 |
| Balances could be edited directly, and closed entries extended | Database triggers refuse both | D3 |
| Late approvals doubled the daily limit | Finished sends count from when they finished | D2 |
| Locked or new-device guardians could approve | They can only reject | D1 |
| Names such as "bKash Support" were allowed | Refused, as are control characters | C4 |
| Scanned QR links were lost at sign-in | Sign-in returns to the page, and only inside this app | Browser |
| Scripts were not limited by the content policy | Only scripts with a random value for each request run | Browser |
| Shops could not withdraw | Shops can cash out | D6 |

## Checks for the new parts

- **Passkey:** The right PIN on another device without the passkey does not sign in. Forged and reused answers fail (A3, Browser).
- **Savings:** Needs a trusted device and 24 hours, and Panic Lock puts the money back (A4).
- **Delivery Pay:** Wrong side, too early, never shipped, silent buyer, reported problem, and three actions at once (E1 to E5).
- **Ledger:** After all attack tests, and after 500 random operations, a full recount must show zero differences.

## Results

| Check | Result on 26 December 2026 |
| --- | --- |
| Core tests on real PostgreSQL | 76 passed |
| Browser tests on the production build | 11 passed |
| Known vulnerabilities in production packages (`npm audit`) | 0 |

## What this does not prove

- The review was done with AI assistance on the author's own project. It is not an independent penetration test or a certification.
- The new parts were tested by the project's own tests, but have not had a second outside review.
- Nothing was tested with real users, real fraud or a hosted server. See [what this does not solve](REQUIREMENTS.md#what-this-does-not-solve).
