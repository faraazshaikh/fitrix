// Who Coach's own conversations may talk to, shared by the weekly check-in (coach-checkin-routes.js) and
// "What did you eat?" (coach-meal-routes.js): the provider the admin set, the yes each of the two needs of
// its own, and one question to the model.
import os from 'node:os';
import * as cfgStore from './coach/config.js';
import { baseUrlFor } from './coach/core/providers.js';
import { isOpenRouter } from './coach/core/adapters/compatible.js';
import { adapterFor } from './coach/adapters/index.js';
import { fetchFor } from './coach/node-fetch.js';

const TIMEOUT_MS = 60000;      // one try
const NAMES = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google Gemini' };

/** The company behind the provider. `key` changes with it and with `version`, and with that the yes is asked again. */
export function company(cfg, version) {
  const base = baseUrlFor(cfg.provider, cfg);
  let host = null;
  try { host = new URL(base).host; } catch { /* a provider with no address of its own */ }
  const router = isOpenRouter(base);
  return { key: `${version}|${cfg.provider}|${host || ''}`, name: NAMES[cfg.provider] || (router ? 'OpenRouter' : host) || cfg.provider, noTraining: router };
}

/**
 * Can this person's words reach a model? { cfg, adapter, cred, who } or { status, error, code, ask? }.
 * Only an HTTP provider: one that spawns a runtime needs the job sandbox, which a live conversation does
 * not go through. `yes`: the consent kept for this conversation; false skips that check. `what`: its name.
 */
export function gate(uid, { yes, version, sends, what = 'the check-in' }) {
  if (!cfgStore.isEnabled()) return { status: 503, error: 'Coach is not switched on on this server', code: 'off' };
  const cfg = cfgStore.load();
  const adapter = adapterFor(cfg.provider);
  if (!adapter) return { status: 503, error: 'no provider configured', code: 'off' };
  if (adapter.spawns !== false) return { status: 503, error: `${what} needs a provider reached over the web (OpenRouter, OpenAI, Anthropic, Gemini or a compatible one)`, code: 'provider' };
  const cred = cfgStore.credentialFor(uid);
  if (!cred.ok) return { status: 403, error: cred.reason === 'shared-account' ? cred.message : 'this profile has no provider account connected', code: cred.reason === 'shared-account' ? 'shared' : 'off' };
  const who = company(cfg, version);
  if (yes !== false && yes?.key !== who.key) return { status: 403, error: 'Coach needs your go-ahead first', code: 'consent', ask: { name: who.name, noTraining: who.noTraining, sends } };
  return { cfg, adapter, cred, who };
}

/**
 * One question. { text } or { error, detail }. `until`: when the whole answer must be there, in ms.
 * `brief`: a small job, asked without thinking first; a model that cannot do that is asked again the usual way.
 */
export async function askModel(g, uid, { system, prompt, images, brief }, until) {
  const left = until - Date.now();
  if (left < 5000) return { error: 'timed out' };
  cfgStore.bindInstanceCredential(uid);
  // The adapter retries inside one call, so the clock for the whole turn is a signal, not a timeout.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), left);
  try {
    const ask = brief => g.adapter.invoke({
      signal: stop.signal,
      cfg: g.cfg, prompt, system, images, brief, env: cfgStore.jobEnv(os.tmpdir(), g.cred), model: cfgStore.modelFor(g.cfg),
      timeoutMs: Math.min(TIMEOUT_MS, left), fetch: fetchFor(TIMEOUT_MS), maxTokens: g.cfg.maxOutputTokens,
    });
    let r = await ask(brief === true);
    if (brief && r && r.code !== 0 && !r.timedOut && /reason|think/i.test(r.stderr || '')) r = await ask(false);
    return r && r.code === 0 ? { text: r.text } : { error: r && r.timedOut ? 'timed out' : 'provider error', detail: r && r.stderr };
  } finally { clearTimeout(timer); }
}
