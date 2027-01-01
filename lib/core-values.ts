export type CoreValueItem = {
  key: string;
  index: number;
  enTitle: string;
  enSubtitle: string;
  arTitle: string;
  arSubtitle: string;
};

export type CoreValuesPayload = {
  required: boolean;
  businessDate: string;
  valuesVersion: string;
  acknowledgedAt: string | null;
  items: CoreValueItem[];
};

export function isCoreValuesRequiredError(error: unknown): error is { code: string } {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === 'CORE_VALUES_REQUIRED'
  );
}
