export async function register() {
  // Hostinger Node.js allows a single HTTP listen(). The API is served
  // from Next.js /api routes instead of a second Express port.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { bindClientIpFromNodeHttp } = await import('./server/src/http/client-ip-bind.js');
    bindClientIpFromNodeHttp();
  }
}
