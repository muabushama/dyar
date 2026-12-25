# Test and performance report

## Automated (no production writes)

- `npm run test:cache` includes cache-family isolation, nav routes, sync families, and financial-permission unit tests.
- Database-writing integration tests are **not** run against production or the Phase 3.9 shared database.

## Browser / idle GETs

Status: **NOT VERIFIED** until migration 011 is applied on an owner-authorized isolated database and the app is run on ports 3001/4001.

Acceptance still required: idle Overview and BOQ editor for 5 minutes with zero extra business GETs; two independently authenticated accounts; AR/EN; Light/Dark/System.

## Production build

Run `npm run build` on this branch before merge. Do not deploy.
