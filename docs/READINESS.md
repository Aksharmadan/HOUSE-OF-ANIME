# House of Anime · Release decision

**NO-GO for commercial launch.** Reviewed 25 December 2026 in the local workspace. Three P0 and five P1 release gates remain open. The current build is suitable for isolated synthetic QA. No vendor credentials were supplied. No real payment, settlement, customer message, courier booking, public deployment or external provider acceptance test was performed.

[Merchant setup](PROVIDERS.md) · [Local instructions](../README.md) · [Latest screenshots](provider-evidence/gallery.html) · [Original design audit and baseline](BASELINE.md)

## Demo owner access

The Render simulator uses email and password for owner sign-in. Before commercial launch, disable the demo password-only setting, enrol the merchant in two-factor authentication and verify recovery. The two-factor test results below cover the default authentication policy.

## Film, reconstruction and owner analytics review · 27 December 2026

**Commercial release remains NO-GO.** These results apply to a local optimized build and a disposable PostgreSQL database. This feature pass did not publish a new build or enable merchant providers.

- All 24 integration tests passed. Coverage includes concurrent view deduplication, owner-only metrics, cancellation and quantity accounting, image replacement, draft isolation and inventory competition. The optimized Next.js build and TypeScript checks passed. The npm production audit reported zero known advisories at the time of the run.
- Chrome reviewed 39 screens at ten widths. The 78 automated accessibility scans in that run reported no violations. Separate checks covered phone and desktop reporting. Manual review remains necessary, particularly contrast against moving imagery. This is browser emulation, not certification on physical devices.
- The eight concept products loaded as textured 3D models in Chrome. A separate browser journey uploaded a photo to a synthetic SKU, ran real CPU reconstruction, received 404 as a guest before approval, loaded the approved model on a mobile viewport and received 404 after removal. The generated model had AR disabled. The tests also exercised pause, resume, instant bag feedback, owner film publication, byte-range playback and reporting.
- **P0 catalogue** remains open. Concept art and AI models are unsuitable as evidence of the exact goods. Check all media rights and match every listing, variant, dimension and price against physical stock. Thin effects, weapons, base details and rear surfaces can be wrong.
- **P1 hosted operations** remain open. The worker is local only. Before offering photo reconstruction to a merchant, provision isolated inference compute, restrict database access to the queue, monitor stale jobs, bound total storage and test recovery. Validate the media pipeline against malformed files and untrusted uploads before broadening owner access. Review the anonymous view retention policy. Counts can be affected by bots, blocked storage and multi-tab use.
- Payments and shipping are still simulated. The existing payment, identity, deployment and other business gates below remain in force.

[Studio and analytics operating guide](STUDIO-OPERATIONS.md)

## Merchant verification follow-up

The workspace configuration check found simulator mode enabled and empty Razorpay and Shiprocket account fields in the private provider settings. The check reported zero failed jobs, overdue jobs, payment exceptions, stale holds and stock discrepancies. Merchant API acceptance remains pending.

Razorpay order recovery now reconciles an ambiguous create response even if reservation cleanup already expired the local order. The regression test expires the order, reconciles its exact receipt and verifies that a late capture goes to manual review with stock released. All 18 local integration tests passed.

GitHub access was verified for the empty destination repository. Publication and deployment are pending the requested completion of merchant testing and P0/P1 fixes. The current build requires local PostgreSQL. Hosted deployment requires a configured hosted database, separate runtime and job credentials, an HTTPS origin and a supervised worker.

## Evidence from the revised build

| Check | Observed outcome | Boundary |
| --- | --- | --- |
| [Integration and concurrency](provider-evidence/tests.txt) | 18 passed, zero skipped. Includes concurrent reservations, final coupon redemption, checkout replay, rollback, rate quotation, refunds, identity separation, upload rejection, return quarantine and stock discrepancies. | Local PostgreSQL 17 and synthetic provider responses. Several unit tests pass an owner flag directly to state transition logic. Separate API tests cover role enforcement. |
| [Provider journey](provider-evidence/provider-ui.txt) | Mobile Chrome checked a [₹4,079.55 total](provider-evidence/checkout.jpg), dismissed the payment UI, [resumed the original order](provider-evidence/pending.jpg) and reached [paid confirmation](provider-evidence/confirmed.jpg). Local HTTP checks covered signed, repeated and modified Razorpay bodies and Shiprocket probe authorization. | Both provider servers and the checkout script were replaced with controlled test fixtures. No provider-hosted UI, production CSP compatibility, real delivery estimates or callback ingress verified. |
| [UI regression](provider-evidence/views/review.json) and [interactions](provider-evidence/interactions.txt) | 39 views, 10 widths from 320 to 1920 px, 117 screenshots, zero reported overflow, broken-image or clipping issues. 78 axe scans reported zero violations and 10 left contrast for human review. Customer registration, owner MFA, fulfilment, catalogue editing, order isolation, keyboard, reduced motion and error recovery ran in Chrome. | General browser sweep uses local simulators. Chrome automation cannot certify assistive technology or physical devices. |
| [Recovery](provider-evidence/recovery.txt) | A fresh scratch restore of the disposable QA database matched all 11 comparisons, including 13 orders, 20 events, 45 movements, 32 jobs and three RLS policies. | Counts and sums only. No offsite restore, key recovery, full row checksums or failover timing. |
| [Build](provider-evidence/build.txt), [types](provider-evidence/types.txt), [runtime dependency audit](provider-evidence/audit.txt) | Optimized build and TypeScript passed. npm reported zero known runtime dependency vulnerabilities at scan time. | No independent security assessment. |
| [Local performance](provider-evidence/performance.json) | Six samples of home, catalogue and Itachi detail at 390 and 1440 px. LCP 84–112 ms, CLS 0, roughly 0.92–1.21 MB transferred. | Loopback only. No network throttling, provider SDK or realistic traffic. |
| [Configuration](provider-evidence/configuration.txt) | Expected nonzero exit. Owner factor and provisioning split configured. All three external groups disabled or missing. Preview showed zero failed jobs, overdue jobs, payment exceptions, stale holds or stock discrepancies at inspection time. | Point-in-time check. No evidence of always-on execution or vendor connectivity. |

## P0 · Critical launch blockers

| Gate | Implemented locally | Evidence needed for release |
| --- | --- | --- |
| P0-1 · Payment integrity | Razorpay test keys only. Price, coupon, stock and shipping checked before reservation. Server creates one order, verifies returned identifiers, callback HMAC, fetched capture and exact INR paise. Raw signed events deduplicate by delivery ID and business state. Unexpected late captures enter review. Full refunds use an idempotency key, worker and pending, failed or processed states. | Payments engineer and merchant must run [test-mode acceptance](PROVIDERS.md) with real test credentials and HTTPS events, reconcile payments and refunds with the dashboard, verify failed and delayed events, settle discrepancies, handle partial refunds and disputes, then implement and independently approve the separate live path. Current code rejects live keys. |
| P0-2 · Identity and deployment | Owner-only route with password and replay-protected TOTP, single two-hour session, customer email challenges and reset revocation. New hashes use versioned scrypt. Fresh session tokens, same-origin POST, restricted access to session rows and credential material, session-bound order and shelf policies, separate job database role and private provisioning files. | Platform owner must provision isolated HTTPS staging, TLS database, managed secrets and supervised workers. The web process still holds the job credential for payment operations and has trusted login and session issuance privileges. Separate these trust boundaries, harden CSP and ingress, test abuse limits and logout under load, perform independent review. Enrol the verified merchant with independent MFA recovery and rotation. The local bootstrap seed and password reside on the same machine. |
| P0-3 · Sellable catalogue | Draft and publish controls, version checks, re-encoded raster uploads, stock ledger and discrepancy reporting. | Merchant to approve SKUs, rights, photography, prices, package data, opening counts and tax configuration. All eight seed products remain examples. Exclude seeds, simulator endpoints, fixtures and local secrets from a separately reviewed deployment. The local DB guard deliberately blocks a production database. |

## P1 · High priority

| Gate | Implemented locally | Remaining work |
| --- | --- | --- |
| P1-1 · Fulfilment | Shiprocket API login and renewal, prepaid serviceability and repricing for one measured parcel, owner AWB lookup and authenticated, deduplicated event storage. | Validate with the merchant API user. Complete per-SKU parcel rules and durable order, AWB, pickup, label, cancellation, RTO and reverse-logistics handling. Outbound booking steps are request builders only. Carrier event storage is isolated from test orders. All dispatch actions still simulate shipping. |
| P1-2 · Customer care | Single-use registration, reset and guest-order claim codes. Only matching guest orders can be claimed. Test notifications, customer return requests, owner inspection, quarantine and full refund workflow. | Verify external email deliverability, bounce handling, multi-device recovery, refund exceptions, invoice generation, return eligibility rules, support ownership and escalation. Failed refunds require operator investigation. |
| P1-3 · Operations | Durable jobs, leases, retry backoff, failed-job markers, stock release, aggregate health and local restore rehearsal. | Install supervisor, heartbeat, alert routing and dead-letter review. Rehearse provider downtime, replay, migration rollback, encrypted offsite backups and restoration against agreed recovery objectives. Worker polling has a bounded reconciliation window. No external monitoring or scheduler is installed. |
| P1-4 · Privacy and business approval | Restricted roles, private responses, minimal carrier event fields, challenge expiry and sanitized errors. | Merchant and qualified reviewers must approve privacy, terms, returns, shipping, tax, invoice and grievance details. Test retention, deletion, export, access reviews and encryption. Addresses remain in PostgreSQL. Private local test inboxes and dumps persist until removed. |
| P1-5 · Inventory | Row locks, revision checks for concurrent product edits, transactional movements and order transitions, quarantine and discrepancy count. Synthetic divergence was detected without altering stock. | Warehouse lead to reconcile inventory physically, test damaged-item disposition, concurrent edits and realistic peak load. Validate warehouse and channel rules, courier failures and the response to stock mismatches. |

## Remaining lower priorities

- **P2** · Paginate large order and product sets, minimize owner payloads, test low-bandwidth images, validate Safari, Firefox, keyboard and screen readers, resolve contrast uncertainties and clarify guest bag merging. Public indexing remains disabled until domain, approved product metadata, sitemap and canonical URLs are ready.
- **P3** · Add approved alternate views to the remaining concept products.

Release requires evidence against the intended release build for every P0 and P1, merchant approval and a fresh regression run. The earlier [baseline](BASELINE.md) preserves the original visual findings and historical limitations.
