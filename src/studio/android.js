// Bridge to the Code Studio Android app (WebView JavascriptInterface "CodeStudioAndroid").
const B = () => (typeof window !== 'undefined' ? window.CodeStudioAndroid : null);
export const androidAvailable = () => !!B();
const call = (name, ...args) => {
  const b = B(); if (!b || typeof b[name] !== 'function') return { ok: false, message: 'Android アプリでのみ使えます' };
  try { const r = b[name](...args); return typeof r === 'string' ? JSON.parse(r) : { ok: !!r }; } catch (e) { return { ok: false, message: e.message }; }
};
export const android = {
  enabled: () => !!call('isServiceEnabled').ok,
  openSettings: () => call('openAccessibilitySettings'),
  screen: () => call('screen'),
  tap: (x, y) => call('tap', x, y),
  tapNode: (i) => call('tapNode', i),
  type: (i, text, enter) => call('typeText', i, text, enter),
  scroll: (dir, i) => call('scroll', dir, i),
  back: () => call('back'),
  home: () => call('home'),
  launch: (app) => call('launchApp', app),
  openUrl: (url) => call('openUrl', url),
  returnToApp: () => call('returnToApp'),
  keepAlive: (on) => call('keepAlive', !!on),
  notify: (title, text) => call('notify', title, text),
};
