import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncRoute } from '../middleware/auth.js';
import * as tech from '../services/tech.js';
import { listAssignees } from '../services/crm-leads.js';
import { assertTechMutationsAllowed } from '../preview-guard.js';

export const techRouter = Router();

techRouter.use((req, _res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  try {
    assertTechMutationsAllowed();
    next();
  } catch (error) {
    next(error);
  }
});

function q(req: Request): Record<string, unknown> {
  return { ...req.query, ...req.body } as Record<string, unknown>;
}

techRouter.get(
  '/overview',
  asyncRoute(async (_req, res) => {
    res.json(await tech.techOverview());
  })
);

techRouter.get(
  '/workspaces',
  asyncRoute(async (req, res) => {
    res.json(await tech.listWorkspaces(q(req)));
  })
);

techRouter.get(
  '/workspaces/:id',
  asyncRoute(async (req, res) => {
    res.json(await tech.getWorkspace(String(req.params.id)));
  })
);

techRouter.post(
  '/workspaces/request',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        leadId: z.string().min(1),
        managerUserId: z.string().uuid(),
        notes: z.string().optional(),
        requestSurvey: z.boolean().optional(),
        engineerUserId: z.string().uuid().optional(),
        scheduledAt: z.string().optional(),
        requestDrawing: z.boolean().optional(),
        drawingTitle: z.string().optional(),
        drawingKind: z.enum(['2d', '3d']).optional(),
      })
      .parse(req.body);
    res.status(201).json(await tech.requestTechnicalWork(body));
  })
);

techRouter.get(
  '/engineers',
  asyncRoute(async (req, res) => {
    res.json(await listAssignees({ ...q(req), purpose: 'technical_engineer' }));
  })
);

techRouter.get(
  '/products',
  asyncRoute(async (req, res) => {
    res.json(await tech.listProducts(q(req)));
  })
);

techRouter.get(
  '/uom',
  asyncRoute(async (_req, res) => {
    res.json(await tech.listUom());
  })
);

techRouter.get(
  '/surveys',
  asyncRoute(async (req, res) => {
    res.json(await tech.listSurveys(q(req)));
  })
);

techRouter.get(
  '/surveys/:id',
  asyncRoute(async (req, res) => {
    res.json(await tech.getSurvey(String(req.params.id)));
  })
);

techRouter.post(
  '/surveys',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        projectId: z.string().min(1),
        engineerUserId: z.string().uuid(),
        scheduledAt: z.string().min(1),
        notes: z.string().optional(),
      })
      .parse(req.body);
    res.status(201).json(await tech.scheduleSurvey(body));
  })
);

techRouter.patch(
  '/surveys/:id',
  asyncRoute(async (req, res) => {
    const body = z.object({ scheduledAt: z.string().min(1), notes: z.string().optional() }).parse(req.body);
    res.json(await tech.updateSurveySchedule(String(req.params.id), body));
  })
);

techRouter.post(
  '/surveys/:id/approve',
  asyncRoute(async (req, res) => {
    res.json(await tech.approveSurvey(String(req.params.id)));
  })
);

techRouter.post(
  '/surveys/:id/complete',
  asyncRoute(async (req, res) => {
    res.json(await tech.completeSurvey(String(req.params.id), req.body || {}));
  })
);

techRouter.post(
  '/surveys/:id/cancel',
  asyncRoute(async (req, res) => {
    res.json(await tech.cancelSurvey(String(req.params.id)));
  })
);

techRouter.patch(
  '/requirements/items/:id',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        description: z.string().optional(),
        quantity: z.string().optional(),
        uomId: z.string().uuid().optional(),
        notes: z.string().optional(),
        status: z.string().optional(),
      })
      .parse(req.body);
    res.json(await tech.updateRequirement(String(req.params.id), body));
  })
);

techRouter.post(
  '/boq/:id/clone',
  asyncRoute(async (req, res) => {
    res.status(201).json(await tech.cloneBoq(String(req.params.id)));
  })
);

techRouter.get(
  '/drawings',
  asyncRoute(async (req, res) => {
    res.json(await tech.listDrawings(q(req)));
  })
);

techRouter.get(
  '/drawings/:id',
  asyncRoute(async (req, res) => {
    res.json(await tech.getDrawing(String(req.params.id)));
  })
);

techRouter.post(
  '/drawings',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        projectId: z.string().min(1),
        title: z.string().min(1),
        drawingKind: z.enum(['2d', '3d']),
        discipline: z.string().optional(),
        assignedUserId: z.string().uuid().optional(),
      })
      .parse(req.body);
    res.status(201).json(await tech.createDrawing(body));
  })
);

techRouter.post(
  '/drawings/:id/review',
  asyncRoute(async (req, res) => {
    const body = z.object({ action: z.enum(['approve', 'request_revision']), notes: z.string().optional() }).parse(req.body);
    res.json(await tech.reviewDrawing(String(req.params.id), body));
  })
);

techRouter.get(
  '/files/:id',
  asyncRoute(async (req, res) => {
    const file = await tech.downloadFile(String(req.params.id));
    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Content-Disposition', `${file.previewable && req.query.preview === '1' ? 'inline' : 'attachment'}; filename="${file.original_name}"`);
    file.stream.pipe(res);
  })
);

techRouter.get(
  '/requirements',
  asyncRoute(async (req, res) => {
    res.json(await tech.listRooms(q(req)));
  })
);

techRouter.get(
  '/requirements/:id',
  asyncRoute(async (req, res) => {
    res.json(await tech.getRoom(String(req.params.id)));
  })
);

techRouter.post(
  '/requirements/rooms',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        id: z.string().uuid().optional(),
        projectId: z.string().min(1),
        name: z.string().min(1),
        roomType: z.string().optional(),
        areaM2: z.string().optional(),
        notes: z.string().optional(),
        unitId: z.string().uuid().optional(),
      })
      .parse(req.body);
    res.status(body.id ? 200 : 201).json(await tech.upsertRoom(body));
  })
);

techRouter.post(
  '/requirements',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        roomId: z.string().uuid(),
        description: z.string().min(1),
        trade: z.string().optional(),
        category: z.string().optional(),
        productId: z.string().uuid().optional(),
        quantity: z.string().optional(),
        uomId: z.string().uuid().optional(),
        drawingId: z.string().min(1).optional(),
        notes: z.string().optional(),
      })
      .parse(req.body);
    res.status(201).json(await tech.addRequirement(body));
  })
);

techRouter.get(
  '/boq',
  asyncRoute(async (req, res) => {
    res.json(await tech.listBoqs(q(req)));
  })
);

techRouter.get(
  '/boq/:id',
  asyncRoute(async (req, res) => {
    res.json(await tech.getBoq(String(req.params.id)));
  })
);

techRouter.post(
  '/boq',
  asyncRoute(async (req, res) => {
    const body = z.object({ projectId: z.string().min(1), title: z.string().optional() }).parse(req.body);
    res.status(201).json(await tech.createBoq(body));
  })
);

techRouter.post(
  '/boq/:id/lines',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        id: z.string().uuid().optional(),
        description: z.string().min(1),
        uomId: z.string().uuid(),
        quantity: z.string().min(1),
        workCategory: z.string().optional(),
        itemCode: z.string().optional(),
        quantitySource: z.string().optional(),
        drawingId: z.string().min(1).optional(),
        productId: z.string().uuid().optional(),
        roomRequirementId: z.string().uuid().optional(),
        notes: z.string().optional(),
      })
      .parse(req.body);
    res.status(body.id ? 200 : 201).json(await tech.upsertBoqLine(String(req.params.id), body));
  })
);

techRouter.delete(
  '/boq/:id/lines/:lineId',
  asyncRoute(async (req, res) => {
    res.json(await tech.deleteBoqLine(String(req.params.id), String(req.params.lineId)));
  })
);

techRouter.post(
  '/boq/:id/submit',
  asyncRoute(async (req, res) => {
    res.json(await tech.submitBoq(String(req.params.id)));
  })
);

techRouter.post(
  '/boq/:id/approve',
  asyncRoute(async (req, res) => {
    res.json(await tech.approveBoq(String(req.params.id)));
  })
);

techRouter.post(
  '/boq/:id/handoff',
  asyncRoute(async (req, res) => {
    res.json(await tech.handoffBoq(String(req.params.id)));
  })
);
