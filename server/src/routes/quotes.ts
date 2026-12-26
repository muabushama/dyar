import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncRoute } from '../middleware/auth.js';
import * as quotes from '../services/quotes.js';
import { currentUser } from '../auth/context.js';
import { assertTechMutationsAllowed } from '../preview-guard.js';

export const quotesRouter = Router();

quotesRouter.use((req, _res, next) => {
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

quotesRouter.get('/overview', asyncRoute(async (_req, res) => { res.json(await quotes.quotesOverview()); }));
quotesRouter.get(
  '/lookups/:kind',
  asyncRoute(async (req, res) => {
    res.json(await quotes.quotesLookups(String(req.params.kind), String(req.query.q || '')));
  })
);
quotesRouter.get('/requests', asyncRoute(async (req, res) => { res.json(await quotes.listPricingRequests(q(req))); }));
quotesRouter.get('/requests/:id', asyncRoute(async (req, res) => { res.json(await quotes.getPricingRequest(String(req.params.id))); }));
quotesRouter.post(
  '/requests',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        boqVersionId: z.string().min(1),
        assignedUserId: z.string().uuid().optional(),
        dueOn: z.string().optional(),
        priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
        notes: z.string().optional(),
      })
      .parse(req.body);
    res.status(201).json(await quotes.createPricingRequest(body));
  })
);
quotesRouter.post(
  '/requests/:id/assign',
  asyncRoute(async (req, res) => {
    const body = z.object({ assignedUserId: z.string().uuid() }).parse(req.body);
    res.json(await quotes.assignPricingRequest(String(req.params.id), body.assignedUserId));
  })
);
quotesRouter.post('/requests/:id/start', asyncRoute(async (req, res) => { res.json(await quotes.startPricingRequest(String(req.params.id))); }));
quotesRouter.post(
  '/requests/:id/clarifications',
  asyncRoute(async (req, res) => {
    const body = z.object({ question: z.string().min(1) }).parse(req.body);
    res.status(201).json(await quotes.addClarification(String(req.params.id), body.question));
  })
);
quotesRouter.post('/requests/:id/versions', asyncRoute(async (req, res) => { res.status(201).json(await quotes.createPricingVersion(String(req.params.id))); }));
quotesRouter.get(
  '/pricing/compare',
  asyncRoute(async (req, res) => {
    const a = String(req.query.a || '');
    const b = String(req.query.b || '');
    res.json(await quotes.comparePricingVersions(a, b));
  })
);
quotesRouter.get('/pricing/:id', asyncRoute(async (req, res) => { res.json(await quotes.getPricingVersion(String(req.params.id))); }));
quotesRouter.post(
  '/pricing/:id/lines',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        lines: z.array(
          z.object({
            id: z.string().uuid(),
            materialCost: z.string().optional(),
            laborCost: z.string().optional(),
            otherCost: z.string().optional(),
            sellingUnitPrice: z.string().optional(),
            discountAmount: z.string().optional(),
            taxAmount: z.string().optional(),
            notes: z.string().optional(),
            supplierQuoteRef: z.string().optional(),
          })
        ),
      })
      .parse(req.body);
    res.json(await quotes.savePricingLines(String(req.params.id), body.lines));
  })
);
quotesRouter.post('/pricing/:id/submit', asyncRoute(async (req, res) => { res.json(await quotes.submitPricingVersion(String(req.params.id))); }));
quotesRouter.post('/pricing/:id/approve', asyncRoute(async (req, res) => { res.json(await quotes.approvePricingVersion(String(req.params.id))); }));
quotesRouter.get('/quotations', asyncRoute(async (req, res) => { res.json(await quotes.listQuotations(q(req))); }));
quotesRouter.get('/quotations/:id', asyncRoute(async (req, res) => { res.json(await quotes.getQuotation(String(req.params.id))); }));
quotesRouter.post(
  '/quotations',
  asyncRoute(async (req, res) => {
    const body = z.object({ pricingVersionId: z.string().uuid(), validUntil: z.string().optional() }).parse(req.body);
    res.status(201).json(await quotes.createQuotation(body));
  })
);
quotesRouter.patch(
  '/quotations/:id',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        scopeText: z.string().optional(),
        exclusionsText: z.string().optional(),
        termsText: z.string().optional(),
        validUntil: z.string().optional(),
      })
      .parse(req.body);
    res.json(await quotes.patchQuotation(String(req.params.id), body));
  })
);
quotesRouter.post('/quotations/:id/submit', asyncRoute(async (req, res) => { res.json(await quotes.submitQuotation(String(req.params.id))); }));
quotesRouter.post('/quotations/:id/approve', asyncRoute(async (req, res) => { res.json(await quotes.approveQuotation(String(req.params.id))); }));
quotesRouter.post('/quotations/:id/send', asyncRoute(async (req, res) => { res.json(await quotes.sendQuotation(String(req.params.id))); }));
quotesRouter.post(
  '/quotations/:id/decision',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        decision: z.enum(['accepted', 'rejected', 'negotiation']),
        summary: z.string().min(1),
        channel: z.string().optional(),
      })
      .parse(req.body);
    res.json(await quotes.recordQuoteDecision(String(req.params.id), body));
  })
);
quotesRouter.get(
  '/quotations/:id/pdf',
  asyncRoute(async (req, res) => {
    const { renderQuotationPdf } = await import('../services/quote-pdf.js');
    const pdf = await renderQuotationPdf(String(req.params.id), currentUser());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.setHeader('Content-Length', String(pdf.buffer.length));
    res.end(pdf.buffer);
  })
);
quotesRouter.get('/contracts', asyncRoute(async (req, res) => { res.json(await quotes.listContracts(q(req))); }));
quotesRouter.get('/contracts/:id', asyncRoute(async (req, res) => { res.json(await quotes.getContract(String(req.params.id))); }));
quotesRouter.post(
  '/contracts',
  asyncRoute(async (req, res) => {
    const body = z.object({ quoteId: z.string().min(1) }).parse(req.body);
    res.status(201).json(await quotes.createContract(body));
  })
);
quotesRouter.patch(
  '/contracts/:id',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        startOn: z.string().optional(),
        expectedDeliveryOn: z.string().optional(),
        scopeText: z.string().optional(),
        termsText: z.string().optional(),
        exclusionsText: z.string().optional(),
      })
      .parse(req.body);
    res.json(await quotes.patchContract(String(req.params.id), body));
  })
);
quotesRouter.post(
  '/contracts/:id/stages',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        stages: z.array(
          z.object({
            name: z.string().min(1),
            amount: z.string().optional(),
            percent: z.string().optional(),
            dueOn: z.string().optional(),
            conditions: z.string().optional(),
            notes: z.string().optional(),
          })
        ),
      })
      .parse(req.body);
    res.json(await quotes.savePaymentStages(String(req.params.id), body.stages));
  })
);
quotesRouter.post('/contracts/:id/submit', asyncRoute(async (req, res) => { res.json(await quotes.submitContract(String(req.params.id))); }));
quotesRouter.post('/contracts/:id/approve', asyncRoute(async (req, res) => { res.json(await quotes.approveContract(String(req.params.id))); }));
quotesRouter.post('/contracts/:id/confirm', asyncRoute(async (req, res) => { res.json(await quotes.confirmQuotesContract(String(req.params.id))); }));
quotesRouter.get('/addenda', asyncRoute(async (req, res) => { res.json(await quotes.listAddenda(q(req))); }));
quotesRouter.get('/addenda/:id', asyncRoute(async (req, res) => { res.json(await quotes.getAddendum(String(req.params.id))); }));
quotesRouter.post(
  '/addenda',
  asyncRoute(async (req, res) => {
    const body = z.object({ contractId: z.string().min(1), reason: z.string().min(1), customerRequestText: z.string().optional() }).parse(req.body);
    res.status(201).json(await quotes.createAddendum(body));
  })
);
quotesRouter.post(
  '/addenda/:id/lines',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        lines: z.array(
          z.object({
            description: z.string().min(1),
            quantity: z.string(),
            unitPrice: z.string(),
            costUnitPrice: z.string().optional(),
            kind: z.enum(['add', 'deduct', 'qty_adjust', 'replace']).optional(),
            uomId: z.string().uuid().nullable().optional(),
            sourceLineId: z.string().uuid().nullable().optional(),
            sourceQuoteLineId: z.string().uuid().nullable().optional(),
            sourceBoqLineId: z.string().uuid().nullable().optional(),
          })
        ),
        scheduleImpactDays: z.string().optional(),
        paymentScheduleImpact: z.string().optional(),
      })
      .parse(req.body);
    res.json(await quotes.saveAddendumLines(String(req.params.id), body));
  })
);
quotesRouter.post('/addenda/:id/approve', asyncRoute(async (req, res) => { res.json(await quotes.approveAddendum(String(req.params.id))); }));
quotesRouter.post('/addenda/:id/accept', asyncRoute(async (req, res) => { res.json(await quotes.acceptAddendum(String(req.params.id))); }));
