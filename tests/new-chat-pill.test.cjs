const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const { outputText } = ts.transpileModule(fs.readFileSync(require.resolve('../client/new-chat-pill.tsx'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(os, { providerTab, workProject, chatProject, unavailable = false, fail = false } = {}) {
  let handlers;
  let signal;
  let effect;
  let renderError;
  let unsubscribed = false;
  const pills = [];
  const screens = [];
  const opened = [];
  const creation = [];
  const tree = [];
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
      getPaseoClient: host => ({ host }),
      useHosts: () => [{ serverId: 'remote', status: 'online' }],
      useSettings: key => ({ status: 'ready', values: key === 'view' ? { providerTab } : { chatProject, workProject } }),
    },
    '../shared/settings': { viewState: 'view', providerSidebarSettings: 'provider' },
    './i18n': { messages: { message: key => key }, t: text => text, useAppLanguage() {} },
    './provider-conversations': {
      useNewChatProject: project => ({ configured: !!project, ref: project && !unavailable ? { hostId: project.hostId, id: project.projectId } : undefined, directory: unavailable ? undefined : '/project/root' }),
      async createConversationWorkspace(...args) {
        creation.push(args);
        if (fail) throw new Error('Offline');
        return { hostId: 'remote', id: 'new-workspace' };
      },
    },
  };
  const exports = {};
  new Function('require', 'exports', outputText)(key => {
    assert.ok(key in imports, key);
    return imports[key];
  }, exports);
  const cleanup = exports.addNewChatPill(client, () => opened.push('settings'));
  return {
    cleanup, pills, screens, opened, creation, tree,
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
    snapshot(agent, { id: 'archived', workspaceId: 'first', archivedAt: '2026-01-01' });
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

test('mobile New Chat uses the Work project and opens the new workspace once', async () => {
  const app = setup('ios', { providerTab: 'pi', workProject: { hostId: 'remote', projectId: 'work' } });
  const effect = app.renderScreen();
  effect()(); // React can clean up and restart an effect while creation is pending.
  effect();
  await flush();
  assert.deepEqual(app.creation, [[{ host: 'remote' }, { hostId: 'remote', projectId: 'work', directory: '/project/root' }, 'pi']]);
  assert.deepEqual(app.opened, [{ workspaceId: 'new-workspace', serverId: 'remote' }]);
  await app.cleanup();
});

test('mobile New Chat opens settings if unconfigured and reports unavailable projects or failed creates', async () => {
  const unconfigured = setup('android');
  unconfigured.renderScreen()();
  assert.deepEqual(unconfigured.opened, ['settings']);
  assert.equal(unconfigured.creation.length, 0);
  await unconfigured.cleanup();

  const chatProject = { hostId: 'remote', projectId: 'chats' };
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
  assert.equal(failing.creation[0][2], 'pi-chat');
  assert.match(failing.renderError, /Could not create a conversation.*Offline/);
  assert.deepEqual(failing.opened, []);
  await failing.cleanup();
});
