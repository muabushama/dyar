export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  if (process.env.NODE_ENV !== 'production') {
    return;
  }
  if (process.env.DYAR_EMBED_API === '0') {
    return;
  }

  const { startEmbeddedApi } = await import('./server/dist/embedded.js');
  await startEmbeddedApi();
}
