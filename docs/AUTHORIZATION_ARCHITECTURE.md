# Authorization architecture

## Resolution order

1. Unauthenticated → deny.
2. `users.is_active = false` → deny.
3. Explicit `user_permissions.effect = 'deny'` overrides role grants.
4. Union of role permissions and `user_permissions.effect = 'grant'`.
5. Resource scopes must still match (project / warehouse / department).
6. Missing permission → deny.

Never authorize with `role === 'ceo'` or similar. Roles are rows. Permissions are codes.

Root (`users.is_root`) is a protection flag for last-admin safety and delegation limits (`Cannot grant a permission you do not hold` unless root). It is not a substitute for the permission catalog. The seeded `system_root` role is assigned every catalog code.

## Scopes

`user_access_scopes.scope_type`:

- `all_resources`
- `assigned_projects` / `selected_projects`
- `all_warehouses` / `selected_warehouses`
- `own_department` / `selected_departments`

Empty scopes currently mean unrestricted resource access **if** the action permission is granted. Financial codes remain denied by default for seeded non-admin roles (`finance_mgr` does not receive `finance.profits.read` until an administrator grants it).

## Frontend

Navigation and buttons hide unauthorized actions. That is presentation only. Frontend `hasPermission` uses the server-issued permission list and does not treat `isRoot` as an implicit bypass. Every protected handler calls `assertPermission`.

## Financial permissions

Codes such as `finance.costs.read`, `finance.profits.read`, `accounting.*`, and `hr.payroll.approve` are catalog entries. They can be granted or denied per role or per user without a code change. Seeded `finance_mgr` does not receive them.

## Database boundary

`dyar_runtime` (request time) and leftover `dyar_api` bypass the `anon`/`authenticated` RLS deny policies. Application authorization is enforced in Express. New tables get the same RLS deny policy for `anon`/`authenticated` and DML grants to both roles. Neither runtime role has schema CREATE. Audit table: INSERT+SELECT, no UPDATE/DELETE, plus an immutable trigger.

`/api/state` is session-required, capped at 100 rows per collection, scoped by project/warehouse assignments, and redacts money/payroll fields unless the matching financial permission is present.
