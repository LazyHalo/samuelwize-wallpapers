'use strict';

// Lemon Squeezy license validation/activation. These endpoints authenticate with the
// license key itself (no store/API secret), so they're safe to call from the client.
// Docs: https://docs.lemonsqueezy.com/help/licensing/license-api
const LS_API = 'https://api.lemonsqueezy.com/v1/licenses';

async function postForm(pathname, params) {
  const body = new URLSearchParams(params).toString();
  const res = await fetch(LS_API + pathname, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return res.json();
}

// Validate a key and (best-effort) activate this device. Returns:
//   { ok:true, productId, variantId, instanceId, status }  on success
//   { ok:false, error }                                    otherwise
async function validateAndActivate(key, instanceName) {
  key = String(key || '').trim();
  if (!key) return { ok: false, error: 'Enter a license key.' };
  let v;
  try {
    v = await postForm('/validate', { license_key: key });
  } catch (e) {
    return { ok: false, error: 'Could not reach the license server. Check your connection.' };
  }
  if (!v || !v.valid) return { ok: false, error: (v && v.error) || 'That license key isn’t valid.' };

  const meta = v.meta || {};
  let instanceId = null;
  // Best-effort activation for device tracking; don't block unlock if it's already used.
  try {
    const a = await postForm('/activate', { license_key: key, instance_name: instanceName || 'SamuelWize Wallpapers' });
    if (a && a.activated && a.instance) instanceId = a.instance.id;
  } catch (e) { /* ignore */ }

  return {
    ok: true,
    productId: meta.product_id != null ? meta.product_id : null,
    variantId: meta.variant_id != null ? meta.variant_id : null,
    instanceId,
    status: v.license_key && v.license_key.status,
  };
}

module.exports = { validateAndActivate };
