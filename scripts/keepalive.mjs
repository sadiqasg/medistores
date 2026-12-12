/**
 * Pings either the deployed app's `/api/health` endpoint (`APP_URL`) or
 * Supabase PostgREST directly (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`)
 * to keep the Supabase free-tier project from pausing after 7 days of inactivity.
 */

const appUrl = process.env.APP_URL?.trim();
const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

function buildTarget() {
  if (appUrl) {
    const url = new URL("/api/health", appUrl);
    return { url: url.toString(), method: "GET", headers: {} };
  }

  if (supabaseUrl && serviceRoleKey) {
    const url = new URL("/rest/v1/business_settings?select=id", supabaseUrl);
    const headers = { apikey: serviceRoleKey };
    if (!serviceRoleKey.startsWith("sb_secret_")) {
      headers.Authorization = `Bearer ${serviceRoleKey}`;
    }
    return { url: url.toString(), method: "HEAD", headers };
  }

  throw new Error(
    "Set APP_URL (e.g. https://your-app.vercel.app) or both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
  );
}

const target = buildTarget();
const response = await fetch(target.url, {
  method: target.method,
  headers: target.headers,
  signal: AbortSignal.timeout(15_000),
});

if (!response.ok) {
  const body = await response.text().catch(() => "");
  console.error(`Keepalive ping failed (${response.status} ${response.statusText}): ${body}`);
  process.exit(1);
}

console.log(`Keepalive ping succeeded: ${target.method} ${target.url} -> ${response.status}`);
