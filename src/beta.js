// ChromeOS-only beta program, rolled out in waves (public/beta.json: percent + testers).
export const isChromeOS = () => (navigator.userAgentData?.platform || '').toLowerCase().includes('chrome os') || /\bCrOS\b/.test(navigator.userAgent);

/** Stable 0–99 bucket per GitHub login. */
export function bucket(login = '') {
  let h = 2166136261;
  for (const c of 'cp-beta:' + login) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100;
}

export async function initBeta(app) {
  const st = { eligible: false, features: [], wave: 0 };
  app.beta = st;
  if (!isChromeOS() && !/[?&]cros-beta=1/.test(location.search)) return st;
  let cfg = null;
  try { cfg = await (await fetch('/beta.json', { cache: 'no-cache' })).json(); localStorage.setItem('cp.betaCfg', JSON.stringify(cfg)); }
  catch { try { cfg = JSON.parse(localStorage.getItem('cp.betaCfg')); } catch {} }
  const c = cfg?.chromeos; if (!c) return st;
  const login = app.user?.login || '';
  st.eligible = (c.testers || []).includes(login) || bucket(login) < (c.percent || 0);
  st.features = st.eligible ? c.features || [] : [];
  st.wave = c.wave || 0;
  document.documentElement.classList.toggle('cros-beta', st.eligible);
  return st;
}
