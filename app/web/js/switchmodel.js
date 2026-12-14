// The Switch's reasoning, apart from its drawing: what to offer for an agent in a mode, in what
// order, and in what words. Every sentence here is built from what the agent or the catalog
// says (config/agents.json, AgentProbe.swift); nothing is offered that neither declares.
import { score } from './fuzzy.js';

export const CAPABILITIES = [
  ['authentication', 'Sign-in'], ['accountSelection', 'Choice of account'], ['models', 'Model list'], ['reasoning', 'Reasoning level'],
  ['sessionCreate', 'New sessions'], ['sessionRestore', 'Coming back to a session'], ['modelSwitch', 'Changing model'],
  ['agentSwitch', 'Switching to another agent'], ['permissions', 'Permission requests'], ['attachments', 'Images'],
  ['streaming', 'Replies as they are written'], ['lifecycle', 'Working, needs you, finished'], ['usage', 'Usage'],
  ['cancel', 'Stopping a turn'], ['recovery', 'Recovering from a failure'],
];
export const LEVEL_WORD = { yes: 'Yes', partial: 'Partly', no: 'No' };
export const BILLING = { subscription: 'Subscription', api: 'API-billed', local: 'On this Mac', unknown: 'Billing not known', unsupported: 'Not supported' };
export const EFFORT_NAME = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra', persistent: 'Persistent', minimal: 'Minimal', none: 'None' };
export const effortName = (e) => EFFORT_NAME[e] || (e ? e[0].toUpperCase() + e.slice(1) : '');

/// The same rule as the host's (AgentCatalog.validModel): a name that can only be a name.
export const validModel = (s) => typeof s === 'string' && s.length > 0 && s.length <= 120 && !s.startsWith('-') && /^[A-Za-z0-9._:/@[\]\-+=]+$/.test(s);

/// The modes an agent can be started in on this Mac, each with whether it can and why not.
export function modes(agent) {
  const out = [{ id: 'native', name: 'Native', ok: !!agent.installed, why: agent.installed ? '' : `${agent.name} was not found on this Mac.` }];
  out.push({ id: 'unified', name: 'Unified', ok: !!agent.installed && !!agent.unified,
    why: agent.unified ? (agent.installed ? '' : `${agent.name} was not found on this Mac.`) : agent.unifiedWhy });
  return out;
}

/// One line on whether the agent is there and signed in.
export function connection(agent) {
  if (agent.impostor) return `A program called ${agent.id} is on this Mac, but it is not ${agent.name}.`;
  if (!agent.installed) return 'Not found on this Mac';
  if (!agent.probed) return 'Checking…';
  if (agent.signedIn === true) return 'Signed in';
  if (agent.signedIn === false) return 'Not signed in';
  return 'Installed. It has no way to say whether it is signed in';
}

/// Who pays, in a word and a sentence. `kind` is one of BILLING's keys.
export function billing(agent) {
  if (!agent.installed) return { kind: 'unsupported', word: BILLING.unsupported, text: '' };
  if (agent.signedIn === false) return { kind: 'unknown', word: 'Not signed in', text: `Sign in with ${agent.name}'s own sign-in to use it.` };
  const kind = BILLING[agent.billing] ? agent.billing : 'unknown';
  let text = agent.account || '';
  const env = agent.env || [];
  if (kind === 'api') text = `${text || 'An API key'}. This is paid per use, not from a subscription.`;
  else if (kind === 'subscription' && env.length) text = `${text}. ${list(env)} ${env.length === 1 ? 'is' : 'are'} also set in your shell; ${agent.name} says it is not using ${env.length === 1 ? 'it' : 'them'}.`;
  else if (kind === 'unknown' && !text) text = `${agent.name} does not say how its use is billed.`;
  return { kind, word: BILLING[kind], text };
}

const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/// Whether a model or a reasoning level can be chosen before starting, in this mode.
export function controls(agent, mode) {
  if (mode === 'unified') return { model: (agent.models || []).length > 0, effort: (agent.efforts || []).length > 0, typed: false };
  return { model: !!(agent.native && agent.native.model), effort: !!(agent.native && agent.native.effort) && (agent.efforts || []).length > 0,
    typed: !!(agent.native && agent.native.model) };
}

/// Whether an agent can be given a handoff in this mode. A conversation takes a first message.
/// An agent's own terminal interface does only where its command has a place for one.
export const takesHandoff = (agent, mode) => mode === 'unified' || !!(agent && agent.native && agent.native.prompt);

export const favKey = (agentId, modelId) => `${agentId}/${modelId}`;

/// The models to list: the agent's own choice first, then favourites, then recently used, then
/// the rest in the agent's order; filtered by what was typed. A typed name that is no listed
/// model is offered as itself where the agent takes any name.
export function modelRows(agent, mode, { query = '', favorites = [], recents = [] } = {}) {
  const c = controls(agent, mode);
  if (!c.model) return [];
  const fav = new Set(favorites);
  const recent = recents.filter((r) => r.agent === agent.id && r.model).map((r) => r.model);
  const rows = (agent.models || []).map((m, i) => ({
    id: m.id, name: m.name || m.id, efforts: m.efforts || null, isDefault: !!m.isDefault, favorite: fav.has(favKey(agent.id, m.id)),
    recent: recent.indexOf(m.id), i,
  }));
  const q = query.trim();
  let shown = rows;
  if (q) {
    shown = rows.map((r) => ({ r, s: Math.max(score(q, r.name), score(q, r.id)) })).filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || a.r.i - b.r.i).map((x) => x.r);
  } else {
    const group = (r) => (r.favorite ? 0 : r.recent >= 0 ? 1 : 2);
    shown = [...rows].sort((a, b) => group(a) - group(b) || (group(a) === 1 ? a.recent - b.recent : a.i - b.i));
  }
  const out = shown.map((r) => ({ ...r, group: q ? '' : r.favorite ? 'Favourites' : r.recent >= 0 ? 'Recently used' : 'Models' }));
  if (!q) out.unshift({ id: '', name: `${agent.name}'s own choice`, own: true, group: '' });
  else if (c.typed && validModel(q) && !rows.some((r) => r.id === q)) out.push({ id: q, name: q, typed: true, group: '' });
  return out;
}

/// The reasoning levels to offer for a model: the model's own where the agent gave them.
export function effortRows(agent, mode, modelId) {
  if (!controls(agent, mode).effort) return [];
  const m = (agent.models || []).find((x) => x.id === modelId);
  return (m && m.efforts && m.efforts.length ? m.efforts : agent.efforts || []).map((e) => ({ id: e, name: effortName(e) }));
}

/// What each capability is in this mode: [{ key, label, level, word, note }].
export function capabilityRows(agent, mode) {
  const caps = (agent.capabilities || {})[mode] || {};
  return CAPABILITIES.map(([key, label]) => {
    const [level, note] = caps[key] || ['no', 'Not offered'];
    return { key, label, level, word: LEVEL_WORD[level] || 'No', note: note || '' };
  });
}

/// A choice made whole and valid for the agent and mode: what cannot be chosen is left out.
export function settle(agent, choice) {
  const all = modes(agent);
  let mode = all.find((m) => m.id === choice.mode && m.ok) ? choice.mode : (all.find((m) => m.ok) || {}).id || null;
  if (!mode) return { agent: agent.id, mode: null, model: '', effort: '' };
  const c = controls(agent, mode);
  let model = c.model && choice.model ? choice.model : '';
  if (model && !(agent.models || []).some((m) => m.id === model) && !(c.typed && validModel(model))) model = '';
  const levels = effortRows(agent, mode, model).map((e) => e.id);
  const effort = choice.effort && levels.includes(choice.effort) ? choice.effort : '';
  return { agent: agent.id, mode, model, effort };
}

/// Where the Switch starts: the last choice made for the agent, else the agent's own choices.
export function initial(agents, recents, preferred) {
  const usable = agents.filter((a) => a.installed);
  const agent = usable.find((a) => a.id === preferred) || usable.find((a) => recents.some((r) => r.agent === a.id)) || usable[0] || agents[0] || null;
  if (!agent) return null;
  const last = recents.find((r) => r.agent === agent.id) || {};
  return settle(agent, { mode: last.mode || 'native', model: last.model || '', effort: last.effort || '' });
}

/// What the start button says, and whether it can be pressed.
export function startLabel(agent, choice, { handoff = false } = {}) {
  if (!choice.mode) return { ok: false, text: `${agent.name} is not on this Mac`, why: connection(agent) };
  const b = billing(agent);
  const paid = b.kind === 'api' ? ' (API-billed)' : '';
  return { ok: true, text: `${handoff ? 'Review the handoff' : 'Start'}${paid}`, why: '' };
}
