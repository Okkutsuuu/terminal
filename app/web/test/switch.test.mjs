// The Switch offers only what an agent or the catalog declares, and says who pays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../js/switchmodel.js';

const catalog = JSON.parse(readFileSync(new URL('../../config/agents.json', import.meta.url)));
/// An agent as the host describes it to the interface (App.swift, agentAll).
const agent = (id, over = {}) => {
  const s = catalog.agents.find((a) => a.id === id);
  return {
    id: s.id, name: s.name, vendor: s.vendor, installed: true, impostor: false, probed: true, version: '1.0', billing: 'unknown', account: '', env: [],
    models: s.models.list, modelsFromAgent: false, efforts: s.efforts, unified: !!s.unified, unifiedWhy: s.unifiedWhy, capabilities: s.capabilities,
    native: { model: !!s.native.model, effort: !!s.native.effort, prompt: !!s.native.prompt, session: !!(s.native.sessionID && s.native.resumeSession) }, ...over,
  };
};

test('every capability has a name, and the catalog declares exactly those', () => {
  const keys = M.CAPABILITIES.map((c) => c[0]);
  assert.equal(new Set(keys).size, 15);
  for (const a of catalog.agents) for (const caps of Object.values(a.capabilities)) assert.deepEqual(Object.keys(caps).sort(), [...keys].sort());
  const rows = M.capabilityRows(agent('claude'), 'native');
  assert.equal(rows.length, 15);
  assert.equal(rows.find((r) => r.key === 'usage').word, 'No');
  assert.ok(rows.find((r) => r.key === 'usage').note.length > 0, 'a limit comes with its reason');
});

test('Unified Mode is offered only where the agent has it, with the reason where it does not', () => {
  const claude = M.modes(agent('claude'));
  assert.deepEqual(claude.map((m) => [m.id, m.ok]), [['native', true], ['unified', false]]);
  assert.match(claude[1].why, /Anthropic/);
  assert.deepEqual(M.modes(agent('grok')).map((m) => m.ok), [true, true]);
  assert.deepEqual(M.modes(agent('grok', { installed: false })).map((m) => m.ok), [false, false]);
  assert.equal(M.settle(agent('claude'), { mode: 'unified', model: 'opus', effort: 'high' }).mode, 'native', 'a mode that is not offered is never the choice');
});

test('who pays is said in plain words, and an API key is never quiet', () => {
  assert.deepEqual(M.billing(agent('claude', { signedIn: true, billing: 'subscription', account: 'Claude Max subscription' })),
    { kind: 'subscription', word: 'Subscription', text: 'Claude Max subscription' });
  const api = M.billing(agent('claude', { signedIn: true, billing: 'api', account: 'Anthropic API key (ANTHROPIC_API_KEY)', env: ['ANTHROPIC_API_KEY'] }));
  assert.equal(api.word, 'API-billed');
  assert.match(api.text, /paid per use/);
  assert.equal(M.startLabel(agent('claude', { signedIn: true, billing: 'api' }), { mode: 'native' }).text, 'Start (API-billed)');
  assert.equal(M.startLabel(agent('claude', { signedIn: true, billing: 'subscription' }), { mode: 'native' }).text, 'Start');
  const both = M.billing(agent('claude', { signedIn: true, billing: 'subscription', account: 'Claude Max subscription', env: ['ANTHROPIC_API_KEY'] }));
  assert.match(both.text, /ANTHROPIC_API_KEY is also set/);
  assert.equal(M.billing(agent('opencode')).word, 'Billing not known');
  assert.equal(M.billing(agent('codex', { signedIn: false })).word, 'Not signed in');
  assert.equal(M.billing(agent('codex', { installed: false })).kind, 'unsupported');
});

test('connection status', () => {
  assert.equal(M.connection(agent('codex', { signedIn: true })), 'Signed in');
  assert.equal(M.connection(agent('codex', { signedIn: false })), 'Not signed in');
  assert.equal(M.connection(agent('codex', { installed: false })), 'Not found on this Mac');
  assert.match(M.connection(agent('grok', { installed: false, impostor: true })), /not Grok Build/);
  assert.match(M.connection(agent('opencode')), /no way to say/);
  assert.equal(M.connection(agent('codex', { probed: false })), 'Checking…');
});

test('models: own choice first, favourites, recently used, then the agent\'s order', () => {
  const a = agent('claude');
  const rows = M.modelRows(a, 'native', { favorites: ['claude/sonnet', 'codex/sonnet-x'], recents: [{ agent: 'claude', model: 'haiku' }, { agent: 'codex', model: 'opus' }] });
  assert.deepEqual(rows.map((r) => r.id), ['', 'sonnet', 'haiku', 'fable', 'opus']);
  assert.deepEqual(rows.map((r) => r.group), ['', 'Favourites', 'Recently used', 'Models', 'Models']);
  assert.equal(rows[0].name, "Claude Code's own choice");
});

test('search finds by name or id, and a typed name is offered only where the agent takes one', () => {
  const a = agent('claude');
  assert.deepEqual(M.modelRows(a, 'native', { query: 'son' }).map((r) => r.id), ['sonnet', 'son']);
  assert.equal(M.modelRows(a, 'native', { query: 'son' })[1].typed, true);
  assert.deepEqual(M.modelRows(a, 'native', { query: 'sonnet' }).map((r) => r.id), ['sonnet'], 'a listed model is not offered twice');
  assert.deepEqual(M.modelRows(a, 'native', { query: 'claude-fable-5-2' }).map((r) => [r.id, !!r.typed]), [['claude-fable-5-2', true]]);
  assert.deepEqual(M.modelRows(a, 'native', { query: '--dangerous; rm' }), [], 'something that is not a name is not offered');
  const g = agent('grok', { models: [{ id: 'grok-4.7', name: 'grok-4.7' }] });
  assert.deepEqual(M.modelRows(g, 'unified', { query: 'my-own-model' }), [], 'Unified Mode offers only what the agent lists');
  assert.deepEqual(M.modelRows(agent('opencode'), 'native'), [], 'no model flag, no model list');
});

test('reasoning levels: the model\'s own where the agent gives them, none where it has no control', () => {
  const codex = agent('codex', { models: [{ id: 'gpt-a', name: 'GPT-A', efforts: ['low', 'ultra'] }, { id: 'gpt-b', name: 'GPT-B' }] });
  assert.deepEqual(M.effortRows(codex, 'native', 'gpt-a'), [{ id: 'low', name: 'Low' }, { id: 'ultra', name: 'Ultra' }]);
  assert.deepEqual(M.effortRows(codex, 'native', 'gpt-b').map((e) => e.id), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(M.effortRows(codex, 'native', '').map((e) => e.id), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(M.effortRows(agent('opencode'), 'native', ''), []);
  assert.equal(M.effortName('xhigh'), 'Extra high');
});

test('a choice is settled against what the agent offers', () => {
  const codex = agent('codex', { models: [{ id: 'gpt-a', name: 'GPT-A', efforts: ['low', 'ultra'] }] });
  assert.deepEqual(M.settle(codex, { mode: 'native', model: 'gpt-a', effort: 'ultra' }), { agent: 'codex', mode: 'native', model: 'gpt-a', effort: 'ultra' });
  assert.equal(M.settle(codex, { mode: 'native', model: 'gpt-a', effort: 'high' }).effort, '', 'a level the model does not offer is dropped');
  assert.equal(M.settle(codex, { mode: 'native', model: 'typed-name', effort: '' }).model, 'typed-name');
  assert.equal(M.settle(codex, { mode: 'native', model: '; rm -rf', effort: '' }).model, '');
  assert.deepEqual(M.settle(agent('opencode'), { mode: 'native', model: 'x', effort: 'high' }), { agent: 'opencode', mode: 'native', model: '', effort: '' });
  assert.equal(M.settle(agent('codex', { installed: false }), { mode: 'native' }).mode, null);
});

test('the Switch opens on the last choice, or on the first agent found', () => {
  const agents = [agent('claude', { installed: false }), agent('codex'), agent('grok')];
  assert.equal(M.initial(agents, [], null).agent, 'codex');
  assert.deepEqual(M.initial(agents, [{ agent: 'grok', mode: 'unified', model: '', effort: 'high' }], null), { agent: 'grok', mode: 'unified', model: '', effort: 'high' });
  assert.equal(M.initial(agents, [{ agent: 'grok', mode: 'unified' }], 'codex').agent, 'codex');
  assert.equal(M.initial([], [], null), null);
});

test('a handoff is offered only where the agent can be given a first message', () => {
  assert.equal(M.takesHandoff(agent('grok'), 'unified'), true, 'a conversation takes a first message');
  for (const id of ['claude', 'codex', 'grok']) assert.equal(M.takesHandoff(agent(id), 'native'), true, `${id} takes one as an argument`);
  assert.equal(M.takesHandoff(agent('claude', { native: { model: true } }), 'native'), false, 'an agent whose command has no place for one');
  assert.equal(M.takesHandoff(null, 'native'), false);
});
