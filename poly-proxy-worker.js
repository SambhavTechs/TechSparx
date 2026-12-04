// Optional connection helper for Poly Pizza search (a free Cloudflare Worker).
// Only needed if the app says it "could not reach Poly Pizza".
// It forwards search requests and adds the permission headers browsers require.

const ALLOWED_ORIGIN = '*'; // Better: your site, e.g. 'https://yourname.github.io'

export default {
  async fetch(request) {
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'X-Auth-Token',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(request.url);
    if (request.method !== 'GET' || !url.pathname.startsWith('/v1/search/')) {
      return new Response('Not found', { status: 404, headers: cors });
    }

    const upstream = await fetch(`https://api.poly.pizza${url.pathname}${url.search}`, {
      headers: { 'X-Auth-Token': request.headers.get('X-Auth-Token') ?? '' },
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...cors, 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json' },
    });
  },
};
