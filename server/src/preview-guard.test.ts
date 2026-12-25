import assert from 'node:assert/strict';
import { assertTechMutationsAllowed, isHostingerPreviewRuntime } from './preview-guard.ts';
import { AUTHORIZED_PROJECT_REF } from './project.ts';

function main() {
  assert.equal(isHostingerPreviewRuntime({ DYAR_PREVIEW: '1' }), true);
  assert.equal(isHostingerPreviewRuntime({ HOSTNAME: 'guided-lime-rook-72.hostingersite.com' }), true);
  assert.equal(isHostingerPreviewRuntime({ HOSTNAME: 'localhost' }), false);
  const prodUrl = `postgresql://dyar_runtime.${AUTHORIZED_PROJECT_REF}:x@aws-1-eu-west-1.pooler.supabase.com:5432/postgres`;
  assert.throws(() =>
    assertTechMutationsAllowed({
      DYAR_PREVIEW: '1',
      DATABASE_RUNTIME_URL: prodUrl,
    })
  );
  assert.doesNotThrow(() =>
    assertTechMutationsAllowed({
      DATABASE_RUNTIME_URL: 'postgresql://dyar_runtime@127.0.0.1:5432/dyar_isolated_test',
    })
  );
  console.log('preview write-guard tests passed');
}

main();
