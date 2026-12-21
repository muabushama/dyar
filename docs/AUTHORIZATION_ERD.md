# Implemented authorization schema (v0.2 deviation)

Logical ERD v0.2 `users/roles/permissions` was extended with `user_permissions` (grant/deny), `user_access_scopes`, `user_sessions`, and `password_resets`. Legacy `app_accounts` is retained.

```mermaid
erDiagram
  APP_ACCOUNTS ||--o| USERS : app_account_id
  DEPARTMENTS ||--o{ USERS : department_id
  USERS ||--o{ USER_ROLES : user_id
  ROLES ||--o{ USER_ROLES : role_id
  ROLES ||--o{ ROLE_PERMISSIONS : role_id
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : permission_id
  USERS ||--o{ USER_PERMISSIONS : user_id
  PERMISSIONS ||--o{ USER_PERMISSIONS : permission_id
  USERS ||--o{ USER_ACCESS_SCOPES : user_id
  USERS ||--o{ USER_SESSIONS : user_id
  USERS ||--o{ PASSWORD_RESETS : user_id
  USERS ||--o{ AUDIT_EVENTS : actor_user_id
```
