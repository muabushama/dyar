import assert from 'node:assert/strict';
import { hrefForCrmTab, hrefForModule, parseAppLocation } from './routes.ts';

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
  console.log('nav routes tests passed');
}

void main();
