import { Router } from 'express';
import { z } from 'zod';
import { assertAuthenticated } from '../auth/authorize.js';
import { badRequest } from '../errors.js';
import { asyncRoute, requireSession } from '../middleware/auth.js';
import * as admin from '../services/admin.js';

export const adminRouter = Router();
adminRouter.use(requireSession);

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest('Invalid request');
  return result.data;
}

function paramId(value: string | string[] | undefined): string {
  const id = Array.isArray(value) ? value[0] : value;
  if (!id) throw badRequest('Invalid request');
  return id;
}

adminRouter.get(
  '/users',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    res.json(await admin.listUsers(user, String(req.query.search || '')));
  })
);

adminRouter.post(
  '/users',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(
      z.object({
        username: z.string().min(2),
        arName: z.string().min(1),
        enName: z.string().min(1),
        email: z.string().optional(),
        phone: z.string().optional(),
        departmentId: z.string().uuid().nullable().optional(),
        roleIds: z.array(z.string().uuid()).optional(),
        isActive: z.boolean().optional(),
      }),
      req.body
    );
    res.status(201).json(await admin.createUser(user, body));
  })
);

adminRouter.patch(
  '/users/:id',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    await admin.updateUser(user, paramId(req.params.id), parse(z.object({
      arName: z.string().optional(),
      enName: z.string().optional(),
      email: z.string().optional(),
      phone: z.string().optional(),
      departmentId: z.string().uuid().nullable().optional(),
      isActive: z.boolean().optional(),
    }), req.body));
    res.json({ ok: true });
  })
);

adminRouter.put(
  '/users/:id/roles',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(z.object({ roleIds: z.array(z.string().uuid()) }), req.body);
    await admin.setUserRoles(user, paramId(req.params.id), body.roleIds);
    res.json({ ok: true });
  })
);

adminRouter.put(
  '/users/:id/permissions',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(
      z.object({
        permissionCode: z.string().min(1),
        effect: z.enum(['grant', 'deny']).nullable(),
      }),
      req.body
    );
    await admin.setUserPermissionOverride(user, paramId(req.params.id), body.permissionCode, body.effect);
    res.json({ ok: true });
  })
);

adminRouter.put(
  '/users/:id/scopes',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(
      z.object({
        scopes: z.array(
          z.object({
            scopeType: z.enum([
              'all_resources',
              'assigned_projects',
              'selected_projects',
              'all_warehouses',
              'selected_warehouses',
              'own_department',
              'selected_departments',
              'own_assigned',
            ]),
            resourceId: z.string().uuid().nullable().optional(),
          })
        ),
      }),
      req.body
    );
    await admin.setUserScopes(user, paramId(req.params.id), body.scopes);
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/users/:id/effective',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    res.json(await admin.effectiveForUser(user, paramId(req.params.id)));
  })
);

adminRouter.get(
  '/users/:id/sessions',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    res.json(await admin.listSessions(user, paramId(req.params.id)));
  })
);

adminRouter.post(
  '/users/:id/reset-password',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    res.json(await admin.initiateReset(user, paramId(req.params.id)));
  })
);

adminRouter.post(
  '/sessions/:id/revoke',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    await admin.revokeUserSession(user, paramId(req.params.id));
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/roles',
  asyncRoute(async (req, res) => {
    res.json(await admin.listRoles(assertAuthenticated(req.authUser)));
  })
);

adminRouter.post(
  '/roles',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(
      z.object({
        code: z.string().min(2),
        arName: z.string().min(1),
        enName: z.string().min(1),
        description: z.string().optional(),
        cloneFromId: z.string().uuid().optional(),
      }),
      req.body
    );
    res.status(201).json(await admin.createRole(user, body));
  })
);

adminRouter.patch(
  '/roles/:id',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    await admin.updateRole(user, paramId(req.params.id), parse(z.object({
      arName: z.string().optional(),
      enName: z.string().optional(),
      description: z.string().optional(),
      isActive: z.boolean().optional(),
    }), req.body));
    res.json({ ok: true });
  })
);

adminRouter.put(
  '/roles/:id/permissions',
  asyncRoute(async (req, res) => {
    const user = assertAuthenticated(req.authUser);
    const body = parse(z.object({ codes: z.array(z.string().min(1)) }), req.body);
    await admin.setRolePermissions(user, paramId(req.params.id), body.codes);
    res.json({ ok: true });
  })
);

adminRouter.post(
  '/roles/:id/archive',
  asyncRoute(async (req, res) => {
    await admin.archiveRole(assertAuthenticated(req.authUser), paramId(req.params.id));
    res.json({ ok: true });
  })
);

adminRouter.get(
  '/permissions',
  asyncRoute(async (req, res) => {
    res.json(await admin.listPermissions(assertAuthenticated(req.authUser)));
  })
);

adminRouter.get(
  '/departments',
  asyncRoute(async (req, res) => {
    assertAuthenticated(req.authUser);
    res.json(await admin.listDepartments());
  })
);

adminRouter.get(
  '/audit',
  asyncRoute(async (req, res) => {
    res.json(await admin.listAudit(assertAuthenticated(req.authUser), Number(req.query.limit || 100)));
  })
);
