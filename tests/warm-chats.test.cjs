const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');

function load(path, imports, DateImpl = Date) {
  const { outputText } = ts.transpileModule(readFileSync(require.resolve(path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', 'Date', outputText)(name => {
    assert.ok(Object.hasOwn(imports, name), name);
    return imports[name];
  }, exports, DateImpl);
  return exports;
}

const conversations = load('../shared/conversations.ts', {});
const { warmChatMarker, isHiddenWarmChat, isHiddenWarmWorkspace, matchesConversation } = conversations;
const keepAlive = 'conversation-hub.keepAliveAt';
const input = { hostId: 'host', projectId: 'project', provider: 'pi' };

function fixture({ supported = true } = {}) {
  let now = Date.parse('2026-01-01T00:00:00Z');
  const agents = new Map(), workspaces = new Map();
  const values = { workProject: { hostId: 'host', projectId: 'project' } };
  const settings = { read: async () => ({ status: 'ready', values }) };
  const created = [], patches = [], resumed = [];
  const missingSessions = new Set();
  const patch = (item, metadata) => {
    for (const [key, value] of Object.entries(metadata)) {
      if (value === null) delete item.metadata[key];
      else item.metadata[key] = value;
    }
  };
  const api = {
    providers: { async listModels() { return { models: [{ id: 'pi/model', isDefault: true }] }; } },
    projects: { async list() { return { projects: [{ projectId: 'project', projectRootPath: '/project' }] }; } },
    workspaces: { ref: id => ({ refresh: async () => workspaces.get(id), setMetadata: async data => patch(workspaces.get(id), data) }) },
    agents: {
      list: async () => ({ entries: [...agents.values()].map(agent => ({ agent })), pageInfo: { hasMore: false } }),
      ref: id => ({
        refresh: async () => agents.has(id) ? { agent: agents.get(id) } : null,
        setMetadata: async data => { patches.push({ id, data }); patch(agents.get(id), data); },
        async commands() {
          resumed.push(id);
          if (missingSessions.has(id)) return { commands: [], error: "ENOENT: no such file or directory, open '/pi/sessions/missing.jsonl'" };
          agents.get(id).capabilities.supportsStreaming = true;
          return { commands: [], error: null };
        },
      }),
    },
    dispose() {},
  };
  const client = {
    getLastServerInfoMessage: () => ({ serverId: 'host', features: { entityMetadata: supported, creationLifecycle: true } }),
    async createWorkspace(request) {
      created.push(request);
      const workspace = { id: `workspace-${created.length}`, metadata: structuredClone(request.metadata ?? {}) };
      const agent = { id: `agent-${created.length}`, workspaceId: workspace.id, status: 'idle', capabilities: { supportsStreaming: true }, metadata: structuredClone(request.agent.metadata) };
      workspaces.set(workspace.id, workspace);
      agents.set(agent.id, agent);
      return { workspace, agent };
    },
  };
  const local = { client: async () => client, close: async () => {} };
  const { WarmChats } = load('../server/warm-chats.ts', {
    'node:os': require('node:os'), 'node:path': require('node:path'), './local-host': {},
    '@getpaseo/client': { createPaseoApi: () => api }, '../shared/conversations': conversations,
  }, class extends Date { static now() { return now; } constructor() { super(now); } });
  return { manager: () => new WarmChats(settings, local), agents, workspaces, values, created, patches, resumed, missingSessions, advance: ms => { now += ms; } };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const open = manager => manager.open(input, 'host');

test('daemon warms one hidden slot per configured provider; concurrent clicks reuse it until the first turn', async () => {
  const f = fixture();
  f.values.chatProject = f.values.workProject;
  const m = f.manager();
  m.tick();
  await settle();
  assert.equal(f.created.length, 2);
  assert.ok([...f.agents.values()].every(isHiddenWarmChat));
  assert.ok([...f.workspaces.values()].every(isHiddenWarmWorkspace));
  const [first, second] = await Promise.all([open(m), open(m)]);
  assert.deepEqual(first, second);
  const agent = [...f.agents.values()].find(item => item.workspaceId === first.workspaceId);
  assert.equal(agent.metadata[warmChatMarker].provider, 'pi');
  assert.equal(isHiddenWarmChat(agent), false);
  assert.equal(isHiddenWarmWorkspace(f.workspaces.get(first.workspaceId)), false);
  assert.equal(f.created.length, 2);
  agent.status = 'running';
  m.used(structuredClone(agent));
  m.used(structuredClone(agent));
  await settle();
  assert.equal(f.created.length, 3);
  assert.equal(agent.metadata[warmChatMarker], undefined);
  const next = await open(m);
  assert.notDeepEqual(next, first);
  assert.equal(f.created.length, 3);
  await m.close();
});

test('keep-alive refreshes only the current slot, including after opening it', async () => {
  const f = fixture();
  const m = f.manager();
  await open(m);
  f.advance(29 * 60_000);
  m.tick();
  await settle();
  assert.equal(f.patches.length, 0);
  f.advance(60_000);
  m.tick();
  await settle();
  assert.deepEqual(f.patches, [{ id: 'agent-1', data: { [keepAlive]: '2026-01-01T00:30:00.000Z' } }]);
  const old = f.agents.get('agent-1');
  old.status = 'running';
  m.used(structuredClone(old));
  await settle();
  f.advance(30 * 60_000);
  m.tick();
  await settle();
  assert.equal(old.metadata[keepAlive], undefined);
  assert.equal(f.agents.get('agent-2').metadata[keepAlive], '2026-01-01T01:00:00.000Z');
  await m.close();
});

test('restart recovers the same empty slot and starts its saved runtime; a missed first turn never reuses a used chat', async () => {
  const f = fixture();
  let m = f.manager();
  const first = await open(m);
  await m.close();
  const old = f.agents.get('agent-1');
  old.capabilities.supportsStreaming = false;
  m = f.manager();
  m.tick();
  await settle();
  assert.deepEqual(f.resumed, ['agent-1']);
  assert.deepEqual(await open(m), first);
  assert.equal(f.created.length, 1);
  await m.close();
  old.lastUserMessageAt = '2026-01-01T00:01:00.000Z';
  m = f.manager();
  assert.notDeepEqual(await open(m), first);
  assert.equal(old.metadata[warmChatMarker], undefined);
  assert.equal(f.created.length, 2);
  await m.close();
});

test('opening after restart replaces a missing empty Pi session without deleting its chat', async () => {
  const f = fixture();
  let m = f.manager();
  const first = await open(m);
  await m.close();
  const old = f.agents.get('agent-1');
  old.status = 'closed';
  old.capabilities.supportsStreaming = false;
  f.missingSessions.add(old.id);
  m = f.manager();
  const [second, repeated] = await Promise.all([open(m), open(m)]);
  assert.notDeepEqual(second, first);
  assert.deepEqual(repeated, second);
  assert.equal(f.created.length, 2);
  assert.deepEqual(f.resumed, [old.id]);
  assert.equal(old.metadata[warmChatMarker], undefined);
  assert.ok(f.workspaces.has(first.workspaceId));
  await m.close();
});

test('background maintenance replaces a missing unopened Pi session with a hidden slot', async () => {
  const f = fixture();
  let m = f.manager();
  m.tick();
  await settle();
  await m.close();
  const old = f.agents.get('agent-1');
  old.status = 'closed';
  old.capabilities.supportsStreaming = false;
  f.missingSessions.add(old.id);
  m = f.manager();
  m.tick();
  await settle();
  assert.equal(f.created.length, 2);
  assert.equal(old.metadata[warmChatMarker], undefined);
  assert.ok(isHiddenWarmChat(f.agents.get('agent-2')));
  assert.ok(isHiddenWarmWorkspace(f.workspaces.get('workspace-2')));
  await m.close();
});

test('remote or unsupported hosts return the ordinary-create fallback', async () => {
  const f = fixture({ supported: false });
  const m = f.manager();
  assert.equal(await m.open({ ...input, hostId: 'remote' }, 'host'), null);
  assert.equal(await open(m), null);
  assert.equal(f.created.length, 0);
  await m.close();
});

test('unopened slots stay out of Conversation Hub title search and ordinary lists', () => {
  const agent = { id: 'spare', hostId: 'host', title: 'Search me', status: 'idle', metadata: { [warmChatMarker]: { provider: 'pi', projectId: 'project', hidden: true } } };
  const options = { ...conversations.defaultConversationOptions, search: 'search' };
  assert.equal(matchesConversation(agent, options), false);
  agent.metadata[warmChatMarker].hidden = false;
  assert.equal(matchesConversation(agent, options), true);
});
