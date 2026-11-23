// The client's address comes from exactly one header: the one the proxy in
// front of Optimus sets and overwrites. Any other header can be sent by the
// client itself, which would let it pick its own "IP" and slip past per-IP
// rate limits. Set CLIENT_IP_HEADER to match the deployment:
//   Coolify with Traefik (the default proxy): x-real-ip   (default off Vercel)
//   Coolify with Caddy: x-forwarded-for
//   Cloudflare proxying in front: cf-connecting-ip
//   Vercel: x-vercel-forwarded-for                         (default on Vercel)
export function clientIpHeader(environment = process.env) {
  const configured = environment.CLIENT_IP_HEADER?.trim().toLowerCase();
  if (configured) return configured;
  return environment.VERCEL ? "x-vercel-forwarded-for" : "x-real-ip";
}

export function getClientIp(request, environment = process.env) {
  const value = request?.headers?.get(clientIpHeader(environment));
  // Proxies append to x-forwarded-for; the first entry is the client.
  return value?.split(",")[0]?.trim() || null;
}
