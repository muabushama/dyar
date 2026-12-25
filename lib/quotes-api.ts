import { dyarRequest, type DyarRequestInit } from './dyar-api';
import { fetchPage, toQuery, type PageResult } from './module-api';

export type { PageResult };

export function getQuotesOverview(init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>('/api/quotes/overview', init);
}

export function listPricingRequests(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<Record<string, unknown>>('/api/quotes/requests', params, init);
}

export function getPricingRequest(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/quotes/requests/${encodeURIComponent(id)}`, init);
}

export function createPricingRequest(body: Record<string, unknown>) {
  return dyarRequest('/api/quotes/requests', { method: 'POST', body: JSON.stringify(body) });
}

export function assignPricingRequest(id: string, assignedUserId: string) {
  return dyarRequest(`/api/quotes/requests/${encodeURIComponent(id)}/assign`, { method: 'POST', body: JSON.stringify({ assignedUserId }) });
}

export function startPricingRequest(id: string) {
  return dyarRequest(`/api/quotes/requests/${encodeURIComponent(id)}/start`, { method: 'POST' });
}

export function addClarification(id: string, question: string) {
  return dyarRequest(`/api/quotes/requests/${encodeURIComponent(id)}/clarifications`, { method: 'POST', body: JSON.stringify({ question }) });
}

export function createPricingVersion(requestId: string) {
  return dyarRequest(`/api/quotes/requests/${encodeURIComponent(requestId)}/versions`, { method: 'POST' });
}

export function getPricingVersion(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/quotes/pricing/${encodeURIComponent(id)}`, init);
}

export function savePricingLines(id: string, lines: unknown[]) {
  return dyarRequest(`/api/quotes/pricing/${encodeURIComponent(id)}/lines`, { method: 'POST', body: JSON.stringify({ lines }) });
}

export function submitPricingVersion(id: string) {
  return dyarRequest(`/api/quotes/pricing/${encodeURIComponent(id)}/submit`, { method: 'POST' });
}

export function approvePricingVersion(id: string) {
  return dyarRequest(`/api/quotes/pricing/${encodeURIComponent(id)}/approve`, { method: 'POST' });
}

export function listQuotations(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<Record<string, unknown>>('/api/quotes/quotations', params, init);
}

export function getQuotation(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/quotes/quotations/${encodeURIComponent(id)}`, init);
}

export function createQuotation(body: Record<string, unknown>) {
  return dyarRequest('/api/quotes/quotations', { method: 'POST', body: JSON.stringify(body) });
}

export function patchQuotation(id: string, body: Record<string, unknown>) {
  return dyarRequest(`/api/quotes/quotations/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function submitQuotation(id: string) {
  return dyarRequest(`/api/quotes/quotations/${encodeURIComponent(id)}/submit`, { method: 'POST' });
}

export function approveQuotation(id: string) {
  return dyarRequest(`/api/quotes/quotations/${encodeURIComponent(id)}/approve`, { method: 'POST' });
}

export function sendQuotation(id: string) {
  return dyarRequest(`/api/quotes/quotations/${encodeURIComponent(id)}/send`, { method: 'POST' });
}

export function recordQuoteDecision(id: string, body: Record<string, unknown>) {
  return dyarRequest(`/api/quotes/quotations/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify(body) });
}

export function quotationPdfHref(id: string) {
  return `/api/quotes/quotations/${encodeURIComponent(id)}/pdf`;
}

export function listContracts(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<Record<string, unknown>>('/api/quotes/contracts', params, init);
}

export function getContract(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/quotes/contracts/${encodeURIComponent(id)}`, init);
}

export function createContract(quoteId: string) {
  return dyarRequest('/api/quotes/contracts', { method: 'POST', body: JSON.stringify({ quoteId }) });
}

export function patchContract(id: string, body: Record<string, unknown>) {
  return dyarRequest(`/api/quotes/contracts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function savePaymentStages(id: string, stages: unknown[]) {
  return dyarRequest(`/api/quotes/contracts/${encodeURIComponent(id)}/stages`, { method: 'POST', body: JSON.stringify({ stages }) });
}

export function submitContract(id: string) {
  return dyarRequest(`/api/quotes/contracts/${encodeURIComponent(id)}/submit`, { method: 'POST' });
}

export function approveContract(id: string) {
  return dyarRequest(`/api/quotes/contracts/${encodeURIComponent(id)}/approve`, { method: 'POST' });
}

export function confirmContract(id: string) {
  return dyarRequest(`/api/quotes/contracts/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
}

export function quotesLookups(kind: 'boqs' | 'staff' | 'contracts', q = '', init: DyarRequestInit = {}) {
  const suffix = q ? `?q=${encodeURIComponent(q)}` : '';
  return dyarRequest<{ items: Array<{ value: string; label: string; hint?: string }> }>(`/api/quotes/lookups/${kind}${suffix}`, init);
}

export function getAddendum(id: string, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/quotes/addenda/${encodeURIComponent(id)}`, init);
}

export function acceptAddendum(id: string) {
  return dyarRequest(`/api/quotes/addenda/${encodeURIComponent(id)}/accept`, { method: 'POST' });
}

export function comparePricingVersions(a: string, b: string, init: DyarRequestInit = {}) {
  return dyarRequest<Record<string, unknown>>(`/api/quotes/pricing/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`, init);
}

export function listAddenda(params: Record<string, string | number | undefined> = {}, init: DyarRequestInit = {}) {
  return fetchPage<Record<string, unknown>>('/api/quotes/addenda', params, init);
}

export function createAddendum(body: Record<string, unknown>) {
  return dyarRequest('/api/quotes/addenda', { method: 'POST', body: JSON.stringify(body) });
}

export function saveAddendumLines(id: string, lines: unknown[]) {
  return dyarRequest(`/api/quotes/addenda/${encodeURIComponent(id)}/lines`, { method: 'POST', body: JSON.stringify({ lines }) });
}

export function approveAddendum(id: string) {
  return dyarRequest(`/api/quotes/addenda/${encodeURIComponent(id)}/approve`, { method: 'POST' });
}

export { toQuery };
