import { NextRequest } from 'next/server';
import { dispatchDyarApi } from '@/lib/dyar-backend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return dispatchDyarApi(request);
}
