const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function compile(path) {
  const { outputText } = ts.transpileModule(fs.readFileSync(require.resolve(path), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const run = new Function('require', 'exports', outputText);
  return imports => {
    const exports = {};
    run(key => {
      assert.ok(key in imports, key);
      return imports[key];
    }, exports);
    return exports;
  };
}
const loadPill = compile('../client/new-chat-pill.tsx');
const loadCreation = compile('../client/provider-conversations.ts');
const flush = () => new Promise(resolve => setImmediate(resolve));
const chatProject = { hostId: 'remote', projectId: 'chats' };
const workProject = { hostId: 'remote', projectId: 'work' };
const chatTarget = { ...chatProject, provider: 'pi-chat' };

function setup(os, { providerTab, chatProject, workProject, unavailable = false, fail = false, openWarm = async () => null } = {}) {
  let handlers;
  let signal;
  let effect;
  let renderError;
  let unsubscribed = false;
  const pills = [];
  const screens = [];
  const opened = [];
  const creation = [];
  const requestedModels = [];
  const warmRequests = [];
  const tree = [];
  const hostClient = {
    providers: { async listModels(provider) {
      requestedModels.push(provider);
      return { models: [{ id: 'default', isDefault: true }] };
    } },
    workspaces: { async create(request) {
      creation.push(request);
      if (fail) throw new Error('Offline');
      return { id: 'new-workspace' };
    } },
  };
  const hostHooks = {
    useHosts: () => [{ serverId: 'remote', status: 'online' }],
    useProjects: ({ hosts, where }) => unavailable ? [] : ['chats', 'work']
      .map(id => ({ ref: { hostId: 'remote', id } })).filter(item => hosts.includes(item.ref.hostId) && where(item)).map(item => item.ref),
    useProject: (ref, select) => ref.id ? select({ rootPath: `/${ref.id}` }) : null,
    useWorkspace: () => null,
  };
  const warmContract = {};
  const client = {
    addComposerPill(input) {
      const pill = { ...input, removed: false };
      pills.push(pill);
      return { remove: () => { pill.removed = true; } };
    },
    addScreen(input) {
      const screen = { ...input, removed: false };
      screens.push(screen);
      return () => { screen.removed = true; };
    },
    openScreen(input) { opened.push(input); },
    paseo: { agents: { async list(options) {
      ({ signal } = options);
      assert.deepEqual(options.subscribe, {});
      return { subscription: { subscribe(next) { handlers = next; return () => { unsubscribed = true; }; } } };
    } } },
  };
  const jsx = (type, props) => tree.push({ type, props });
  const imports = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react': { useEffect: fn => { effect = fn; }, useRef: current => ({ current }), useState: current => [current, value => { renderError = value; }] },
    'react-native': { Platform: { OS: os }, ActivityIndicator: 'ActivityIndicator', Text: 'Text', View: 'View' },
    '@getpaseo/plugin/client': {
      ...hostHooks,
      getPaseoClient(host) { assert.equal(host, 'remote'); return hostClient; },
      useRpc(contract) {
        assert.equal(contract, warmContract);
        return async request => { warmRequests.push(request); return openWarm(request); };
      },
      useSettings: key => ({ status: 'ready', values: key === 'view' ? { providerTab } : { chatProject, workProject } }),
    },
    '../shared/warm-chat-rpc': { openWarmChat: warmContract },
    '../shared/conversations': { isHiddenWarmChat: agent => agent.metadata?.['conversation-hub.warmChat']?.hidden === true },
    '../shared/settings': { viewState: 'view', providerSidebarSettings: 'provider' },
    './i18n': { messages: { message: key => key }, t: text => text, useAppLanguage() {} },
    './provider-conversations': loadCreation({ '@getpaseo/plugin/client': hostHooks }),
  };
  const { addNewChatPill } = loadPill(imports);
  const cleanup = addNewChatPill(client, () => opened.push('settings'));
  return {
    cleanup, pills, screens, opened, creation, requestedModels, warmRequests, tree,
    get signal() { return signal; },
    get handlers() { return handlers; },
    get unsubscribed() { return unsubscribed; },
    get renderError() { return renderError; },
    renderScreen() {
      assert.equal(screens.length, 1);
      screens[0].Component({ navigation: { openWorkspace: ref => opened.push(ref) }, theme: { colors: {} } });
      const component = tree.at(-1);
      component.type(component.props);
      return effect;
    },
  };
}

test('composer pill is native-only and follows live agents', async () => {
  const web = setup('web');
  await web.cleanup();
  assert.equal(web.screens.length, 0);
  assert.equal(web.signal, undefined);

  for (const platform of ['ios', 'android']) {
    const app = setup(platform);
    await flush();
    const agent = { id: 'agent', workspaceId: 'first' };
    const snapshot = (...agents) => app.handlers.snapshot({ entries: agents.map(agent => ({ agent })) });
    snapshot(agent, { id: 'archived', workspaceId: 'first', archivedAt: '2026-01-01' }, {
      id: 'warm', workspaceId: 'warm-workspace', metadata: { 'conversation-hub.warmChat': { hidden: true } },
    });
    snapshot(agent);
    assert.equal(app.pills.length, 1);
    assert.equal(app.pills[0].button.icon, 'MessageCirclePlus');
    app.pills[0].button.behavior.onPress();
    assert.deepEqual(app.opened, [{ screenId: 'new-chat' }]);
    snapshot({ ...agent, workspaceId: 'second' });
    assert.equal(app.pills[0].removed, true);
    assert.equal(app.pills[1].workspaceId, 'second');
    app.handlers.update({ type: 'agent_update', payload: { kind: 'remove', agentId: 'agent' } });
    assert.equal(app.pills[1].removed, true);
    snapshot(agent);
    await app.cleanup();
    assert.ok(app.pills.every(pill => pill.removed));
    assert.ok(app.screens[0].removed && app.unsubscribed && app.signal.aborted);
  }
});

test('mobile New Chat opens the warm Chats workspace once even while Work is selected', async () => {
  const app = setup('ios', { providerTab: 'pi', workProject, chatProject, openWarm: async () => ({ workspaceId: 'warm-workspace' }) });
  const effect = app.renderScreen();
  effect()(); // React can clean up and restart an effect while the request is pending.
  effect();
  await flush();
  assert.deepEqual(app.warmRequests, [chatTarget]);
  assert.deepEqual(app.creation, []);
  assert.deepEqual(app.opened, [{ workspaceId: 'warm-workspace', serverId: 'remote' }]);
  await app.cleanup();
});

test('mobile New Chat falls back to a normal pi-chat workspace when the warm slot is unavailable', async () => {
  for (const openWarm of [async () => null, async () => { throw new Error('RPC unavailable'); }]) {
    const app = setup('android', { providerTab: 'pi', workProject, chatProject, openWarm });
    app.renderScreen()();
    await flush();
    assert.deepEqual(app.warmRequests, [chatTarget]);
    assert.deepEqual(app.requestedModels, ['pi-chat']);
    assert.deepEqual(app.creation, [{
      source: { kind: 'directory', projectId: 'chats', path: '/chats' }, background: false,
      agent: { cwd: '/chats', config: { provider: 'pi-chat/default' } },
    }]);
    assert.deepEqual(app.opened, [{ workspaceId: 'new-workspace', serverId: 'remote' }]);
    await app.cleanup();
  }
});

test('mobile New Chat opens settings if Chats is unconfigured and reports unavailable projects or failed creates', async () => {
  const unconfigured = setup('android', { providerTab: 'pi', workProject });
  unconfigured.renderScreen()();
  assert.deepEqual(unconfigured.opened, ['settings']);
  assert.equal(unconfigured.creation.length, 0);
  await unconfigured.cleanup();

  const unavailable = setup('android', { chatProject, unavailable: true });
  unavailable.renderScreen()();
  assert.deepEqual(unavailable.opened, []);
  assert.equal(unavailable.creation.length, 0);
  const alert = unavailable.tree.find(node => node.props.accessibilityRole === 'alert');
  assert.match(alert.props.children, /project for new chats is unavailable/);
  await unavailable.cleanup();

  const failing = setup('android', { chatProject, fail: true });
  failing.renderScreen()();
  await flush();
  assert.deepEqual(failing.requestedModels, ['pi-chat']);
  assert.match(failing.renderError, /Could not create a conversation.*Offline/);
  assert.deepEqual(failing.opened, []);
  await failing.cleanup();
});
