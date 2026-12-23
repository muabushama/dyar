# Next phase backlog — UI/UX and performance

Documented 2026-12-22 after integrating the database foundation, authentication, dynamic RBAC, security hardening, and Phase 3 CRM into `main`.

Phase 3.5 work lives on `feature/premium-ux-workflow-performance`. See [PHASE3_5_IMPLEMENTATION_PLAN.md](PHASE3_5_IMPLEMENTATION_PLAN.md).

These items are **intentionally deferred** from the Phase 3 integration. Do not start Phase 4 or any new business module as part of this backlog.

## Forms and data entry

- Redesign and improve all forms.
- Improve field inputs, dropdowns, validation, and error messages.
- Improve data-entry workflows and usability.

## Loading and empty states

- Add consistent skeleton loaders across all modules.
- Improve loading, empty, and error states.

## Performance and data fetching

- Optimize API requests and database queries.
- Implement appropriate caching, request deduplication, and targeted data fetching.
- Reduce unnecessary re-renders, polling, database egress, and full-state refreshes.
- Improve frontend responsiveness and overall application performance.

## Layout and administration UI

- Improve mobile responsiveness and Arabic RTL layouts.
- Improve the users and permissions matrix interface.

## Out of scope until a later approved phase

- Phase 4 and new business modules (inventory posting, accounting policies, quotations/BOQ posting, and similar).
- Hostinger production deploy.
- Database recreation or access to the retired Supabase project.
