# Payment API verification fixtures

These contracts and report outcomes are synthetic demonstration data. They do not describe production behavior and are not results from an independent test runner.

1. Load and index Payments API, Storefront, and optionally Release Tools. Add `@nxtdemo/storefront` to Release Tools’ service dependencies for an indirect consumer.
2. Run Context Lab on Payments API and Storefront. Open **Verify a change with this context**.
3. Register a Payment API contract linked to Payments API. Upload `payment-original.json` and one updated fixture. The service can also be mapped by `@nxtdemo/payments`.
4. Run a comparison. Configure `Payment contract: checkout-accepts-response` as the required suite and case.
5. On the report, download the evidence template. It contains the current verification and contract bindings. For a **synthetic passing** test, set the outcome to `passed` and counts to `{"passed":1,"failed":0,"skipped":0}`. Set the execution timestamp to the current time. For a synthetic failure, change the result and counts to failed. For stale evidence, keep the verification ID and change the revision to another valid hash.

| Scenario | Input | Expected |
| --- | --- | --- |
| A | Original → breaking | Blocked, even without evidence. Storefront is a potential direct consumer. |
| B | Original → compatible, matching passing evidence | Ready |
| C | Original → compatible, evidence missing or stale | Needs Review |
| D | Original → compatible, matching failed evidence | Blocked |
| E | Original → uncertain | Needs Review, even with passing evidence |
