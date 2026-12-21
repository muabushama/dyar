# Permission registry

Source of truth: [server/src/auth/catalog.ts](../server/src/auth/catalog.ts). The migrator upserts codes into `permissions` and never deletes extras.

## How to add a permission for a new module

1. Append a `PermissionDef` in `catalog.ts` with a stable `module.action` code.
2. Run `npm run migrate --prefix server` (upsert).
3. Grant the code to roles via `/api/admin/roles/:id/permissions` or a seed list in `DEFAULT_ROLE_PERMISSIONS`.
4. Call `assertPermission(req.authUser, 'your.module.action')` in the route. Do not check role names.

## Sensitive codes

`is_sensitive: true` in the catalog (financials, prices, valuation, accounting, payroll). The admin matrix asks for confirmation before saving them on a role.
