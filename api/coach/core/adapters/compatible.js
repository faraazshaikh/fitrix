/* Any OpenAI-compatible endpoint: Ollama, LM Studio, vLLM, OpenRouter, a gateway of your own.
 * Same wire shape as openai.js; the base URL comes from configuration and the key is optional.
 * `max_tokens` rather than `max_completion_tokens` because that is the field every one of
 * those servers understands, except OpenAI's own reasoning models and Azure OpenAI, which want
 * the newer one (#869, openai.js wantsCompletionTokens). */
import { httpAdapter } from './http.js';
import { chatCompletionsSpec, wantsCompletionTokens, isReasoningModel } from './openai.js';

// temperature 0: a plan diff wants determinism, and greedy decoding is also what grammar-
// constrained sampling on a local server handles fastest. A gateway that mounts the API under a
// path without a version (Open WebUI's /openai) is reached by the 404 fallback in http.js (#508).
// A gateway that refuses with a 400 that names nothing gets the compatibility ladder (#804).
// OpenRouter passes a request on to whichever host serves the model, and some of those keep or train
// on what they get. `data_collection: 'deny'` leaves only hosts whose policy says they do not; with
// none for this model the request is refused, which is the right answer for health data. It is part of
// the body every compatibility rung starts from, so no fallback drops it.
export const isOpenRouter = base => { try { return /(^|\.)openrouter\.ai$/i.test(new URL(base).hostname); } catch { return false; } };
export const compatibleSpec = chatCompletionsSpec('compatible', {
  // `brief`: no thinking first, for a small job. Naming the foods of a meal took DeepSeek V4.1 Flash 30 to 40
  // seconds, 98% of its answer being thoughts, and effort 'low' changed nothing (measured 31 Dec 2026).
  extra: ({ base, brief }) => (isOpenRouter(base) ? { provider: { data_collection: 'deny' }, ...(brief ? { reasoning: { effort: 'none' } } : {}) } : {}),
  // Another model behind a gateway can be another company, which nobody said yes to: it fails and
  // names the model instead, and the admin picks the next one.
  keepModel: true,
  maxTokensField: at => (wantsCompletionTokens(at) ? 'max_completion_tokens' : 'max_tokens'),
  // A reasoning model takes only its default temperature: not sent, rather than refused first.
  temperature: ({ model }) => (isReasoningModel(model) ? null : 0),
  versionlessFallback: true,
  compatLadder: true
});
export default httpAdapter(compatibleSpec);
