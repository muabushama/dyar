import assert from 'node:assert/strict';
import { hrefForCrmTab, hrefForModule, hrefForProject, hrefForQuotesTab, hrefForTechTab, parseAppLocation } from './routes.ts';

async function main() {
  assert.equal(parseAppLocation('/').module, 'overview');
  assert.equal(parseAppLocation('/overview').module, 'overview');
  assert.equal(parseAppLocation('/crm').crmTab, 'overview');
  assert.equal(parseAppLocation('/crm/customers').crmTab, 'customers');
  assert.equal(parseAppLocation('/crm/opportunities').crmTab, 'leads');
  const profile = parseAppLocation('/crm/customers/11111111-1111-4111-8111-111111111111');
  assert.equal(profile.crmTab, 'profile');
  assert.equal(profile.recordId, '11111111-1111-4111-8111-111111111111');
  assert.equal(profile.valid, true);
  assert.equal(parseAppLocation('/crm/customers/not-a-uuid').valid, false);
  const parsed = parseAppLocation('/crm/opportunities', 'view=kanban&q=secret');
  assert.equal(parsed.view, 'kanban');
  assert.equal(hrefForModule('sales'), '/crm');
  assert.equal(hrefForCrmTab('customers'), '/crm/customers');
  assert.ok(!JSON.stringify(parsed).includes('secret'));
  assert.equal(parseAppLocation('/tech').techTab, 'overview');
  assert.equal(parseAppLocation('/tech/surveys').techTab, 'surveys');
  const survey = parseAppLocation('/tech/surveys/11111111-1111-4111-8111-111111111111');
  assert.equal(survey.valid, true);
  assert.equal(survey.recordId, '11111111-1111-4111-8111-111111111111');
  assert.equal(parseAppLocation('/tech/nope').valid, false);
  const drawing = parseAppLocation('/tech/drawings/42');
  assert.equal(drawing.valid, true);
  assert.equal(drawing.recordId, '42');
  const boqCode = parseAppLocation('/tech/boq/BOQ-004');
  assert.equal(boqCode.valid, true);
  assert.equal(boqCode.recordId, 'BOQ-004');
  const scoped = parseAppLocation('/tech/surveys', 'project=11111111-1111-4111-8111-111111111111&view=calendar');
  assert.equal(scoped.projectId, '11111111-1111-4111-8111-111111111111');
  assert.equal(scoped.view, 'calendar');
  assert.equal(
    hrefForTechTab('surveys', null, { project: '11111111-1111-4111-8111-111111111111', view: 'calendar' }),
    '/tech/surveys?project=11111111-1111-4111-8111-111111111111&view=calendar'
  );
  assert.equal(hrefForTechTab('drawings', '99'), '/tech/drawings/99');
  assert.equal(parseAppLocation('/quotes').module, 'quotes');
  assert.equal(parseAppLocation('/quotes/quotations').quotesTab, 'quotations');
  assert.equal(hrefForQuotesTab('contracts', 'CNT-001'), '/quotes/contracts/CNT-001');
  assert.equal(hrefForModule('quotes'), '/quotes');
  const project = parseAppLocation('/projects/11111111-1111-4111-8111-111111111111', 'view=stages');
  assert.equal(project.module, 'projects');
  assert.equal(project.recordId, '11111111-1111-4111-8111-111111111111');
  assert.equal(project.view, 'stages');
  assert.equal(hrefForProject('11111111-1111-4111-8111-111111111111'), '/projects/11111111-1111-4111-8111-111111111111');
  assert.equal(
    hrefForProject('11111111-1111-4111-8111-111111111111', 'stages'),
    '/projects/11111111-1111-4111-8111-111111111111?view=stages'
  );
  console.log('nav routes tests passed');
}

void main();
