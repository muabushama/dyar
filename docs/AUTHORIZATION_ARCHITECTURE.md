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

Navigation and buttons hide unauthorized actions. That is presentation only. Every `/api/admin/*` handler calls `assertPermission`.

## Database boundary

`dyar_api` bypasses the `anon`/`authenticated` RLS deny policies (same as today). Application authorization is enforced in Express. New tables get the same RLS deny policy for `anon`/`authenticated` and DML grants to `dyar_api` only. Audit table: INSERT+SELECT, no UPDATE/DELETE, plus an immutable trigger.
