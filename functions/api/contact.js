// POST /api/contact: sends the homepage inquiry form through EmailJS.
// Cloudflare Pages Function, ported from the old Vercel handler in api/contact.js.
// Needs EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY and TURNSTILE_SECRET_KEY in the
// Pages project's environment variables (Settings > Variables and Secrets; the Turnstile secret as
// an encrypted secret).

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

// Spam checks run in this order: honeypot, minimum fill time, then (after the field checks)
// Turnstile, so junk requests don't use up siteverify calls.
const MIN_FILL_MS = 3000;
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Ask Cloudflare whether a Turnstile token is genuine. Returns true, false, or null when
// Cloudflare couldn't be reached.
async function verifyTurnstile(token, secret, ip) {
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  form.append('idempotency_key', crypto.randomUUID());
  try {
    const res = await fetch(SITEVERIFY, { method: 'POST', body: form });
    const data = await res.json();
    if (!data.success) console.warn('Turnstile rejected:', JSON.stringify(data['error-codes'] || []));
    return data.success === true;
  } catch (err) {
    console.error('Turnstile siteverify failed:', err);
    return null;
  }
}

const corsHeaders = {
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function readBody(request) {
  const type = request.headers.get('Content-Type') || '';
  try {
    if (type.includes('application/json')) return await request.json();
    if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
      return Object.fromEntries(await request.formData());
    }
  } catch {
    return null;
  }
  return null;
}

export async function onRequestOptions() {
  return new Response(null, { status: 200, headers: corsHeaders });
}

export async function onRequestPost({ request, env }) {
  const body = await readBody(request);
  if (!body) return json({ error: 'Missing required fields' }, 400);

  const { from_name, from_email, from_institution, message, company_url } = body;

  // 1. Honeypot: company_url is hidden with CSS, so people leave it empty and bots fill it.
  //    Answer with a fake success so the bot moves on, and send nothing.
  if (company_url) return json({ ok: true });

  // 2. Too fast: the page sends how long it had been open (elapsed_ms). Anything missing or under
  //    3 seconds didn't come from a person filling the form in.
  const elapsed = Number(body.elapsed_ms);
  if (!Number.isFinite(elapsed) || elapsed < MIN_FILL_MS) {
    return json({ error: 'Please wait a moment and try again.' }, 400);
  }

  if (!from_name || !from_email || !message) {
    return json({ error: 'Missing required fields' }, 400);
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(from_email)) {
    return json({ error: 'Invalid email address' }, 400);
  }

  // 3. Turnstile: the token from the widget must check out with Cloudflare's siteverify.
  if (!env.TURNSTILE_SECRET_KEY) {
    console.error('TURNSTILE_SECRET_KEY is not set; refusing to send without a bot check.');
    return json({ error: 'Failed to send. Please email us directly.' }, 500);
  }
  const token = body['cf-turnstile-response'];
  if (typeof token !== 'string' || !token || token.length > 2048) {
    return json({ error: 'Verification failed' }, 403);
  }
  const human = await verifyTurnstile(token, env.TURNSTILE_SECRET_KEY, request.headers.get('CF-Connecting-IP'));
  if (human === null) return json({ error: 'Verification is unavailable. Please try again.' }, 503);
  if (!human) return json({ error: 'Verification failed' }, 403);

  try {
    const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: env.EMAILJS_SERVICE_ID,
        template_id: env.EMAILJS_TEMPLATE_ID,
        user_id: env.EMAILJS_PUBLIC_KEY,
        template_params: {
          from_name,
          from_email,
          from_institution: from_institution || 'Not provided',
          message,
        },
      }),
    });

    if (!response.ok) {
      console.error('EmailJS error:', response.status, await response.text());
      throw new Error('Email delivery failed');
    }

    return json({ ok: true });
  } catch (err) {
    console.error(err);
    return json({ error: 'Failed to send. Please email us directly.' }, 500);
  }
}

// Anything else (GET, PUT, ...) gets the same 405 the Vercel handler returned.
export async function onRequest() {
  return json({ error: 'Method not allowed' }, 405);
}
