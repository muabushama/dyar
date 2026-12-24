import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { currentUser } from '../auth/context.js';
import { badRequest } from '../errors.js';
import { asyncRoute } from '../middleware/auth.js';
import * as analytics from '../services/crm-analytics.js';
import * as campaigns from '../services/crm-campaigns.js';
import * as leads from '../services/crm-leads.js';
import * as overview from '../services/crm-overview.js';
import * as crm from '../services/crm.js';

const router = Router();

function q(req: Request): Record<string, unknown> {
  return { ...req.query, ...req.body } as Record<string, unknown>;
}

function csv(res: Response, file: { csv: string; filename: string }) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(file.csv);
}

router.get(
  '/lookups',
  asyncRoute(async (req, res) => {
    res.json({ items: await crm.listLookups(typeof req.query.category === 'string' ? req.query.category : undefined) });
  })
);
router.post(
  '/lookups',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        category: z.string().min(1),
        code: z.string().min(1),
        arName: z.string().min(1),
        enName: z.string().min(1),
        isActive: z.boolean().optional(),
        sortOrder: z.number().optional(),
      })
      .parse(req.body);
    res.status(201).json(await crm.upsertLookup(body));
  })
);

router.get(
  '/customers',
  asyncRoute(async (req, res) => {
    res.json(await crm.listCustomers(q(req)));
  })
);
router.get(
  '/customers/export',
  asyncRoute(async (req, res) => {
    csv(res, await crm.exportCustomersCsv(q(req)));
  })
);
router.get(
  '/customers/duplicates',
  asyncRoute(async (req, res) => {
    const phones = typeof req.query.phone === 'string' ? [req.query.phone] : [];
    if (Array.isArray(req.query.phones)) phones.push(...req.query.phones.map(String));
    res.json({
      items: await crm.detectDuplicates({
        phones,
        email: typeof req.query.email === 'string' ? req.query.email : null,
      }),
    });
  })
);
router.get(
  '/customers/:id/profile',
  asyncRoute(async (req, res) => {
    res.json(await crm.getCustomerProfile(String(req.params.id)));
  })
);
router.get(
  '/customers/:id',
  asyncRoute(async (req, res) => {
    res.json(await crm.getCustomer(String(req.params.id)));
  })
);
router.post(
  '/customers',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        fullName: z.string().min(1),
        phone: z.string().min(1),
        extraPhones: z.array(z.object({ phone: z.string().min(1), label: z.string().optional() })).optional(),
        email: z.string().email().optional().nullable(),
        customerType: z.string().optional().nullable(),
        source: z.string().optional().nullable(),
        campaignId: z.string().uuid().optional().nullable(),
        notes: z.string().optional().nullable(),
        assignedUserId: z.string().uuid().optional().nullable(),
        acknowledgeDuplicates: z.boolean().optional(),
      })
      .parse(req.body);
    res.status(201).json(await crm.createCustomer(body));
  })
);
router.patch(
  '/customers/:id',
  asyncRoute(async (req, res) => {
    res.json(await crm.updateCustomer(String(req.params.id), req.body || {}));
  })
);
router.post(
  '/customers/:id/archive',
  asyncRoute(async (req, res) => {
    res.json(await crm.archiveCustomer(String(req.params.id)));
  })
);
router.post(
  '/customers/:id/merge',
  asyncRoute(async (req, res) => {
    const body = z.object({ loserId: z.string().min(1) }).parse(req.body);
    res.json(await crm.mergeCustomers(String(req.params.id), body.loserId));
  })
);

router.get(
  '/units',
  asyncRoute(async (req, res) => {
    res.json(await leads.listUnits(q(req)));
  })
);
router.post(
  '/units',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        customerId: z.string().min(1),
        address: z.string().min(1),
        areaName: z.string().optional().nullable(),
        unitType: z.string().min(1),
        areaM2: z.union([z.string(), z.number()]).optional().nullable(),
        finishingStatus: z.string().optional().nullable(),
        requestedWork: z.string().optional().nullable(),
        surveyNotes: z.string().optional().nullable(),
      })
      .parse(req.body);
    res.status(201).json(await leads.createUnit(body));
  })
);
router.patch(
  '/units/:id',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        address: z.string().min(1).optional(),
        areaName: z.string().nullable().optional(),
        unitType: z.string().min(1).optional(),
        areaM2: z.union([z.string(), z.number()]).nullable().optional(),
        finishingStatus: z.string().nullable().optional(),
        requestedWork: z.string().nullable().optional(),
        surveyNotes: z.string().nullable().optional(),
      })
      .parse(req.body || {});
    res.json(await leads.updateUnit(String(req.params.id), body));
  })
);
router.post(
  '/units/:id/archive',
  asyncRoute(async (req, res) => {
    res.json(await leads.archiveUnit(String(req.params.id)));
  })
);
router.get(
  '/users/assignees',
  asyncRoute(async (req, res) => {
    res.json(await leads.listAssignees(q(req)));
  })
);

router.get(
  '/leads',
  asyncRoute(async (req, res) => {
    res.json(await leads.listLeads(q(req)));
  })
);
router.get(
  '/leads/export',
  asyncRoute(async (req, res) => {
    csv(res, await leads.exportLeadsCsv(q(req)));
  })
);
router.get(
  '/leads/:id',
  asyncRoute(async (req, res) => {
    res.json(await leads.getLead(String(req.params.id)));
  })
);
router.post(
  '/leads',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        customerId: z.string().optional(),
        fullName: z.string().optional(),
        phone: z.string().optional(),
        acknowledgeDuplicates: z.boolean().optional(),
        arLoc: z.string().min(1),
        enLoc: z.string().min(1),
        area: z.union([z.string(), z.number()]),
        arFinish: z.string().min(1),
        enFinish: z.string().min(1),
        assignedUserId: z.string().uuid().optional().nullable(),
        campaignId: z.string().uuid().optional().nullable(),
        source: z.string().optional().nullable(),
        unitId: z.string().uuid().optional().nullable(),
        followUp: z.string().optional(),
        notes: z.string().optional(),
      })
      .parse(req.body);
    res.status(201).json(await leads.createLead(body));
  })
);
router.patch(
  '/leads/:id',
  asyncRoute(async (req, res) => {
    const raw = (req.body || {}) as Record<string, unknown>;
    if (raw.status !== undefined || raw.lostReason !== undefined) {
      throw badRequest('Use POST /api/crm/leads/:id/stage to change lead status');
    }
    const body = z
      .object({
        arLoc: z.string().min(1).optional(),
        enLoc: z.string().min(1).optional(),
        area: z.union([z.string(), z.number()]).optional(),
        arFinish: z.string().min(1).optional(),
        enFinish: z.string().min(1).optional(),
        assignedUserId: z.string().uuid().nullable().optional(),
        campaignId: z.string().uuid().nullable().optional(),
        source: z.string().nullable().optional(),
        unitId: z.string().uuid().nullable().optional(),
        followUp: z.string().optional(),
        notes: z.string().optional(),
      })
      .parse(raw);
    res.json(await leads.updateLead(String(req.params.id), body));
  })
);
router.post(
  '/leads/:id/archive',
  asyncRoute(async (req, res) => {
    res.json(await leads.archiveLead(String(req.params.id)));
  })
);
router.post(
  '/leads/:id/stage',
  asyncRoute(async (req, res) => {
    const body = z.object({ status: z.string().min(1), lostReason: z.string().optional() }).parse(req.body);
    res.json(await leads.updateLeadStage(String(req.params.id), body));
  })
);
router.post(
  '/leads/:id/reopen',
  asyncRoute(async (req, res) => {
    res.json(await leads.reopenLead(String(req.params.id)));
  })
);
router.post(
  '/leads/:id/follow-ups',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        date: z.string().min(1),
        note: z.string().min(1),
        time: z.string().optional(),
        channel: z.string().optional(),
        assignedUserId: z.string().uuid().optional(),
      })
      .parse(req.body);
    res.status(201).json(await leads.scheduleFollowUp(String(req.params.id), body));
  })
);
router.post(
  '/leads/:id/initialize-project',
  asyncRoute(async (req, res) => {
    const body = z.object({ managerUserId: z.string().uuid() }).parse(req.body || {});
    res.status(201).json(await leads.initializeProject(String(req.params.id), body));
  })
);
router.post(
  '/leads/:id/confirm-contract',
  asyncRoute(async (req, res) => {
    res.json(await leads.confirmContract(String(req.params.id)));
  })
);
router.post(
  '/leads/:id/surveys',
  asyncRoute(async (req, res) => {
    const body = z.object({ scheduledAt: z.string().min(1), notes: z.string().optional() }).parse(req.body);
    res.status(201).json(await leads.requestSiteSurvey(String(req.params.id), body));
  })
);

router.get(
  '/follow-ups',
  asyncRoute(async (req, res) => {
    res.json(await leads.listFollowUps(q(req)));
  })
);
router.post(
  '/follow-ups/:id/complete',
  asyncRoute(async (req, res) => {
    res.json(await leads.completeFollowUp(String(req.params.id)));
  })
);
router.post(
  '/follow-ups/:id/cancel',
  asyncRoute(async (req, res) => {
    const body = z.object({ reason: z.string().min(1) }).parse(req.body);
    res.json(await leads.cancelFollowUp(String(req.params.id), body.reason));
  })
);
router.post(
  '/follow-ups/:id/reschedule',
  asyncRoute(async (req, res) => {
    const body = z.object({ date: z.string().min(1), note: z.string().optional() }).parse(req.body || {});
    res.json(await leads.rescheduleFollowUp(String(req.params.id), body));
  })
);

router.get(
  '/customers/:id/interactions',
  asyncRoute(async (req, res) => {
    res.json({ items: await leads.listInteractions(String(req.params.id)) });
  })
);
router.post(
  '/interactions',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        customerId: z.string().min(1),
        leadCode: z.string().optional(),
        channel: z.string().min(1),
        notes: z.string().min(1),
      })
      .parse(req.body);
    res.status(201).json(await leads.addInteraction(body));
  })
);

router.get(
  '/campaigns',
  asyncRoute(async (req, res) => {
    res.json(await campaigns.listCampaigns(q(req)));
  })
);
router.get(
  '/campaigns/export',
  asyncRoute(async (req, res) => {
    csv(res, await campaigns.exportCampaignsCsv(q(req)));
  })
);
router.get(
  '/campaigns/:id/performance',
  asyncRoute(async (req, res) => {
    res.json(await campaigns.getCampaignPerformance(String(req.params.id), q(req)));
  })
);
router.get(
  '/campaigns/:id',
  asyncRoute(async (req, res) => {
    res.json(await campaigns.getCampaign(String(req.params.id)));
  })
);
router.post(
  '/campaigns',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        name: z.string().min(1),
        platform: z.string().optional().nullable(),
        startsOn: z.string().optional().nullable(),
        endsOn: z.string().optional().nullable(),
        status: z.string().optional(),
        notes: z.string().optional().nullable(),
        description: z.string().optional().nullable(),
        ownerUserId: z.string().uuid().optional().nullable(),
        budgetAmount: z.string().optional().nullable(),
        actualSpend: z.string().optional().nullable(),
      })
      .parse(req.body);
    res.status(201).json(await campaigns.createCampaign(body));
  })
);
router.patch(
  '/campaigns/:id',
  asyncRoute(async (req, res) => {
    res.json(await campaigns.updateCampaign(String(req.params.id), req.body || {}));
  })
);
router.post(
  '/campaigns/:id/archive',
  asyncRoute(async (req, res) => {
    res.json(await campaigns.archiveCampaign(String(req.params.id)));
  })
);

router.get(
  '/overview',
  asyncRoute(async (_req, res) => {
    res.json(await overview.crmOverview());
  })
);
router.get(
  '/analytics',
  asyncRoute(async (req, res) => {
    res.json(await analytics.crmAnalytics(q(req)));
  })
);

router.get(
  '/me',
  asyncRoute(async (_req, res) => {
    const user = currentUser();
    res.json({ id: user.id, permissions: user.effectivePermissions, scopes: user.scopes });
  })
);

export const crmRouter = router;
