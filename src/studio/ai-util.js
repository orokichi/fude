// Shared AI helpers for Code Studio views.
import { streamChat, hasKey, missingKeyMessage } from '../ai.js';
export async function ask(app, messages, opts = {}) {
  if (!hasKey()) { app.toast(missingKeyMessage(), 'error'); throw new Error('no-key'); }
  return streamChat(messages, opts);
}
let marked = null;
export async function md(src) {
  if (!marked) { const m = await import('marked'); marked = m.marked; marked.setOptions({ gfm: true, breaks: false }); }
  // strip raw <script> for safety in the preview pane
  return marked.parse(src || '').replace(/<script[\s\S]*?<\/script>/gi, '');
}
