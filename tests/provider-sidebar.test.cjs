const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(path, imports = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(require.resolve(path), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(name => {
    assert.ok(name in imports, name);
    return imports[name];
  }, exports);
  return exports;
}

const start = load('../client/provider-conversations.ts').createProviderConversation;
const workspace = (hostId, id) => ({ kind: 'workspace', id, hostId, key: JSON.stringify([hostId, id]) });
const target = workspace('remote', 'inbox');

function api(models) {
  const requests = [];
  return { requests, client: {
    providers: { listModels: async provider => { requests.push(['models', provider]); return models; } },
    workspaces: { ref: id => ({ agents: { create: async config => {
      requests.push(['create', id, config]);
      return { id: 'new-agent' };
    } } }) },
  } };
}

test('creates an empty session in the exact workspace with the selected provider and default model', async () => {
  const { requests, client } = api({ models: [{ id: 'first' }, { id: 'default/foo', isDefault: true }] });
  assert.deepEqual(await start(client, target, 'pi-chat'), { kind: 'agent', id: 'new-agent', hostId: 'remote', key: '["remote","new-agent"]' });
  assert.deepEqual(requests, [['models', 'pi-chat'], ['create', 'inbox', { config: { provider: 'pi-chat/default/foo' } }]]);
});

test('uses a selectable fallback or does not create a session when a provider is unavailable', async () => {
  const { requests, client } = api({ models: [{ id: 'disabled', isDefault: true, isSelectable: false }, { id: 'fallback' }] });
  await start(client, target, 'pi');
  assert.deepEqual(requests.at(-1), ['create', 'inbox', { config: { provider: 'pi/fallback' } }]);
  for (const response of [{ models: [{ id: 'disabled', isSelectable: false }] }, { error: 'Provider disabled' }]) {
    const mock = api(response);
    await assert.rejects(start(mock.client, target, 'pi-chat'), /No selectable model|Provider disabled/);
    assert.deepEqual(mock.requests, [['models', 'pi-chat']]);
  }
});

function renderSidebar({ provider = 'pi-chat', configured = true } = {}) {
  const jsx = (type, props) => ({ type, props });
  const { requests, client } = api({ models: [{ id: 'default', isDefault: true }] });
  const opened = [], clients = [], selections = [];
  const settings = { provider: { chatWorkspace: configured ? { hostId: 'remote', workspaceId: 'inbox' } : null }, display: {}, pins: { items: [] } };
  const imports = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react': { useRef: current => ({ current }), useState: current => [current, () => {}] },
    'react-native': { ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@getpaseo/plugin/client': {
      getPaseoClient(host) { clients.push(host); return client; },
      useHosts: () => [{ serverId: 'remote', status: 'online' }],
      useWorkspaces: q => q.where({ ref: target, background: false, archivingAt: null }) ? [target] : [],
      useSettings: id => ({ status: 'ready', values: settings[id] }),
    },
    '@getpaseo/plugin/client/ui': {},
    '../shared/conversations': { defaultConversationOptions: {} },
    '../shared/settings': { displayPreferences: 'display', pinnedConversations: 'pins', providerSidebarSettings: 'provider' },
    './automatic-tree': { Projects: 'Projects' },
    './conversation-view': { ConversationViewContext: { Provider: 'ConversationSettings' } },
    './density': { SidebarDensityProvider: 'Density', useSidebarMetrics: () => ({ showPinned: true }) },
    './i18n': { t: value => value, useAppLanguage() {} },
    './pins': { PinsContext: { Provider: 'PinsSettings' }, pinKey: (host, id) => `${host}:${id}` },
    './provider-conversations': { createProviderConversation: start },
    './sidebar': {
      ActiveSection: 'Active', RecentSection: 'Recent', PinnedSection: 'Pinned', SectionLabel: 'Section',
      useActiveConversations: () => ({ count: 2, rows: [{ hostId: 'remote', id: 'running' }] }),
    },
    './visuals': { FeedbackPressable: 'Button', Glyph: 'Glyph' },
    './view-state': { ViewStateProvider: 'ViewState', useViewState: () => ({ providerTab: provider, setProviderTab: value => selections.push(value) }) },
  };
  const view = { theme: { colors: {} }, layout: { compact: false }, navigation: { openAgent: ref => opened.push(ref) } };
  const { ProviderSidebar } = load('../client/provider-sidebar.tsx', imports);
  const tree = ProviderSidebar({ view, openSettings: () => opened.push('settings') }).props.children.props.children;
  const nodes = [];
  (function walk(node) {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      nodes.push(node);
      walk(typeof node.type === 'function' ? node.type(node.props) : node.props.children);
    }
  })(tree);
  return { nodes, opened, clients, requests, selections };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('ordinary sections use the selected provider while shared activity stays unscoped', () => {
  for (const provider of ['pi-chat', 'pi']) {
    const { nodes, selections } = renderSidebar({ provider });
    const section = name => nodes.find(node => node.type === name).props;
    assert.equal(section('Pinned').options.provider, provider);
    assert.equal(section('Recent').options.provider, provider);
    assert.equal(section('ConversationSettings').value.options.provider, provider);
    assert.equal(section('Active').options.provider, undefined);
    assert.equal(section('Projects').hiddenWorkspaceKey, provider === 'pi-chat' ? target.key : undefined);
    const tabs = nodes.filter(node => node.props.accessibilityRole === 'tab');
    assert.ok(tabs.every(tab => tab.props.style.flex === 1 && tab.props.style.alignItems === 'center'));
    assert.equal(tabs.filter(tab => tab.props.accessibilityState.selected).length, 1);
    tabs.find(tab => !tab.props.accessibilityState.selected).props.onPress();
    assert.deepEqual(selections, [provider === 'pi-chat' ? 'pi' : 'pi-chat']);
  }
});

test('Recent excludes the rows shown in shared activity, not sessions beyond its display limit', () => {
  for (const provider of ['pi-chat', 'pi']) {
    const { nodes } = renderSidebar({ provider });
    const recent = nodes.find(node => node.type === 'Recent').props;
    const active = nodes.find(node => node.type === 'Active').props.active;
    assert.equal(active.count, 2);
    assert.deepEqual([...recent.excluded], ['remote:running']);
    assert.equal(recent.limit, 10);
  }
});

test('New Chat uses the configured workspace only on Chats; project creation follows the selected tab', async () => {
  const newChat = x => x.nodes.find(node => node.props.accessibilityLabel === 'New conversation');
  const chat = renderSidebar();
  newChat(chat).props.onPress();
  newChat(chat).props.onPress();
  await flush();
  assert.deepEqual(chat.clients, ['remote']);
  assert.deepEqual(chat.requests.at(-1), ['create', 'inbox', { config: { provider: 'pi-chat/default' } }]);
  assert.equal(chat.opened[0].hostId, 'remote');
  const work = renderSidebar({ provider: 'pi' });
  assert.equal(newChat(work), undefined);
  work.nodes.find(node => node.type === 'ConversationSettings').props.value.startConversation.run(workspace('project-host', 'project-space'));
  await flush();
  assert.deepEqual(work.clients, ['project-host']);
  assert.deepEqual(work.requests.at(-1), ['create', 'project-space', { config: { provider: 'pi/default' } }]);
  const unconfigured = renderSidebar({ configured: false });
  newChat(unconfigured).props.onPress();
  assert.deepEqual(unconfigured.opened, ['settings']);
  assert.deepEqual(unconfigured.requests, []);
});
