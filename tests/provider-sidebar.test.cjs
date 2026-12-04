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

const loadCreation = (client = {}) => load('../client/provider-conversations.ts', { '@getpaseo/plugin/client': client });
const workspace = (hostId, id) => ({ kind: 'workspace', id, hostId, key: JSON.stringify([hostId, id]) });
const target = workspace('remote', 'inbox');
const projectRef = (hostId, id) => ({ kind: 'project', id, hostId, key: `${hostId}:${id}` });
const workTarget = workspace('work-host', 'work');

function api(models, create = async () => ({ id: 'new-workspace' })) {
  const requests = [];
  return { requests, client: {
    providers: { listModels: async provider => { requests.push(['models', provider]); return models; } },
    workspaces: {
      create: async input => { requests.push(['new-workspace', input]); return create(input); },
      ref: id => ({ agents: { create: async input => { requests.push(['new-tab', id, input]); return { id: 'new-agent' }; } } }),
    },
  } };
}

const inbox = { hostId: target.hostId, projectId: 'inbox-project', directory: '/inbox' };
const creationRequest = (target, provider) => ['new-workspace', {
  source: { kind: 'directory', path: target.directory, projectId: target.projectId },
  background: false, agent: { cwd: target.directory, config: { provider } },
}];

test('reuses the default model across creation modes without expiry, scoped to host and provider', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { createConversationWorkspace, createWorkspaceConversation } = loadCreation();
  const { requests, client } = api({ models: [{ id: 'first' }, { id: 'default/foo', isDefault: true }] });
  const otherProject = { ...inbox, projectId: 'other-project', directory: '/other' };
  const otherHost = { ...inbox, hostId: 'other-host' };
  assert.deepEqual(await createConversationWorkspace(client, inbox, 'pi-chat'), workspace('remote', 'new-workspace'));
  now += 365 * 24 * 60 * 60 * 1000;
  await createConversationWorkspace(client, otherProject, 'pi-chat');
  await createWorkspaceConversation(client, target, 'pi-chat');
  await createConversationWorkspace(client, inbox, 'pi');
  await createConversationWorkspace(client, otherHost, 'pi-chat');
  assert.deepEqual(requests, [
    ['models', 'pi-chat'], creationRequest(inbox, 'pi-chat/default/foo'),
    creationRequest(otherProject, 'pi-chat/default/foo'),
    ['new-tab', target.id, { config: { provider: 'pi-chat/default/foo' } }],
    ['models', 'pi'], creationRequest(inbox, 'pi/default/foo'),
    ['models', 'pi-chat'], creationRequest(otherHost, 'pi-chat/default/foo'),
  ]);
});

test('does not cache an unavailable model list and can use a selectable fallback', async () => {
  const { createConversationWorkspace } = loadCreation();
  for (const response of [{ models: [{ id: 'disabled', isSelectable: false }] }, { error: 'Provider disabled' }]) {
    const mock = api(response);
    await assert.rejects(createConversationWorkspace(mock.client, inbox, 'pi-chat'), /No selectable model|Provider disabled/);
    assert.deepEqual(mock.requests, [['models', 'pi-chat']]);
  }
  const { requests, client } = api({ models: [{ id: 'disabled', isDefault: true, isSelectable: false }, { id: 'fallback' }] });
  await createConversationWorkspace(client, inbox, 'pi-chat');
  assert.deepEqual(requests, [['models', 'pi-chat'], creationRequest(inbox, 'pi-chat/fallback')]);
});

test('workspace failure refreshes model selection on the next click without retrying creation', async () => {
  const { createConversationWorkspace } = loadCreation();
  const response = { models: [{ id: 'old' }] };
  let fail = true;
  const { requests, client } = api(response, async () => {
    if (fail) throw new Error('Creation failed');
    return { id: 'new-workspace' };
  });
  await assert.rejects(createConversationWorkspace(client, inbox, 'pi'), /Creation failed/);
  assert.deepEqual(requests, [['models', 'pi'], creationRequest(inbox, 'pi/old')]);
  fail = false;
  response.models = [{ id: 'new' }];
  await createConversationWorkspace(client, inbox, 'pi');
  assert.deepEqual(requests.slice(2), [['models', 'pi'], creationRequest(inbox, 'pi/new')]);
});

const noPendingPermissions = () => 0;

function renderSidebar({ chatProject, workProject, provider = 'pi-chat', configured = true, workWorkspace = { hostId: workTarget.hostId, workspaceId: workTarget.id }, archivedProjectKeys = [], archiveOpen = false, compact = false, projectPlusAction = 'new-workspace' } = {}) {
  const jsx = (type, props) => ({ type, props });
  const { requests, client } = api({ models: [{ id: 'default', isDefault: true }] });
  const opened = [], clients = [], selections = [], saved = [], folds = [];
  const providerValues = { ...(chatProject !== undefined && { chatProject }), ...(workProject !== undefined && { workProject }), chatWorkspace: configured ? { hostId: 'remote', workspaceId: 'inbox' } : null, workWorkspace, archivedProjectKeys, projectPlusAction };
  const settings = { provider: providerValues, display: {}, pins: { items: [] } };
  const inboxProject = projectRef('remote', 'inbox-project');
  const workProjectRef = projectRef('work-host', 'work-project');
  const empty = projectRef('remote', 'empty-project');
  const projectSnapshots = [[inboxProject, 'Inbox', '/inbox'], [workProjectRef, 'Work', '/work'], [empty, 'Empty', '/empty']]
    .map(([ref, displayName, rootPath]) => ({ ref, hostId: ref.hostId, displayName, rootPath }));
  const workspaceSnapshots = [
    { ref: target, project: inboxProject, directory: '/inbox' },
    { ref: workspace('remote', 'inbox-worktree'), project: inboxProject, directory: '/worktrees/inbox' },
    { ref: workspace('remote', 'other'), project: projectRef('remote', 'other-project') },
    { ref: workTarget, project: workProjectRef, directory: '/work' },
  ];
  const imports = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react': { useRef: current => ({ current }), useState: current => [current, () => {}] },
    'react-native': { ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@getpaseo/plugin/client': {
      getPaseoClient(host) { clients.push(host); return client; },
      useRpc: () => async () => null,
      useHosts: () => [{ serverId: 'remote', status: 'online' }, { serverId: workTarget.hostId, status: 'online' }],
      useWorkspace: (ref, select) => {
        const snapshot = workspaceSnapshots.find(item => item.ref.key === ref?.key);
        return snapshot ? select(snapshot) : null;
      },
      useProject: (ref, select) => {
        const snapshot = projectSnapshots.find(item => item.ref.key === ref.key);
        return snapshot ? select(snapshot) : null;
      },
      useWorkspaces: q => workspaceSnapshots.filter(item => q.hosts.includes(item.ref.hostId) && q.where(item)).map(item => item.ref),
      useProjects: q => {
        const matches = projectSnapshots.filter(item => (!q.hosts || q.hosts.includes(item.hostId)) && (!q.where || q.where(item)));
        return q.groupBy ? matches.map(item => ({ ...q.groupBy(item), items: [item.ref] })) : matches.map(item => item.ref);
      },
      useSettings: id => ({ status: 'ready', values: settings[id], revision: 'rev', save: async (...args) => { saved.push(args); return true; } }),
    },
    '@getpaseo/plugin/client/ui': { SettingsSection: 'SettingsSection', SettingsCard: 'SettingsCard', SettingsSelect: 'SettingsSelect' },
    '../shared/conversations': load('../shared/conversations.ts'),
    '../shared/warm-chat-rpc': { openWarmChat: {} },
    '../shared/settings': { displayPreferences: 'display', pinnedConversations: 'pins', providerSidebarSettings: 'provider' },
    './automatic-tree': { Projects: 'Projects' },
    './conversation-view': { ConversationViewContext: { Provider: 'ConversationSettings' } },
    './pending-permissions': { usePermissionCount: () => noPendingPermissions },
    './density': { SidebarDensityProvider: 'Density', useSidebarMetrics: () => ({ showPinned: true, toolbar: 28 }) },
    './i18n': { t: value => value, useAppLanguage() {} },
    './pins': { PinsContext: { Provider: 'PinsSettings' }, pinKey: (host, id) => `${host}:${id}` },
    './sidebar': {
      ActiveSection: 'Active', RecentSection: 'Recent', PinnedSection: 'Pinned', SectionLabel: 'Section',
      useActiveConversations: () => ({ count: 2, rows: [{ hostId: 'remote', id: 'running' }] }),
    },
    './visuals': { FeedbackPressable: 'Button', Glyph: 'Glyph' },
    './view-state': {
      ViewStateProvider: 'ViewState', useViewState: () => ({ providerTab: provider, setProviderTab: value => selections.push(value) }),
      useBranchOpen: key => [archiveOpen, open => folds.push([key, open])],
    },
  };
  const view = { theme: { colors: {} }, layout: { compact }, navigation: { openWorkspace: ref => opened.push(ref), openAgent: ref => opened.push(ref) } };
  imports['./provider-conversations'] = loadCreation(imports['@getpaseo/plugin/client']);
  const { ProviderSidebar, ProviderSidebarSettings } = load('../client/provider-sidebar.tsx', imports);
  const tree = ProviderSidebar({ view, openSettings: () => opened.push('settings') }).props.children.props.children;
  const nodes = [];
  function walk(node) {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      nodes.push(node);
      if (node.type === 'Projects') {
        const archived = [...(node.props.archive?.keys ?? [])].map(key => jsx('ArchivedProject', { projectKey: key }));
        walk(node.props.renderSections(jsx('CurrentProjects', {}), archived));
      } else walk(typeof node.type === 'function' ? node.type(node.props) : node.props.children);
    }
  }
  walk(tree);
  const settingsStart = nodes.length;
  walk(ProviderSidebarSettings({ theme: view.theme }));
  const settingsNodes = nodes.splice(settingsStart);
  return { nodes, settingsNodes, opened, clients, requests, selections, saved, folds, providerValues };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('ordinary sections use the selected provider while shared activity stays unscoped', () => {
  for (const provider of ['pi-chat', 'pi']) {
    const { nodes, selections } = renderSidebar({ provider });
    const section = name => nodes.find(node => node.type === name).props;
    const order = nodes.filter(node => ['Active', 'Pinned', 'CurrentProjects', 'Recent'].includes(node.type));
    assert.deepEqual(order.map(node => node.type), ['Active', 'Pinned', 'CurrentProjects', 'Recent']);
    assert.equal(section('Pinned').options.provider, provider);
    assert.equal(section('Recent').options.provider, provider);
    assert.equal(section('ConversationSettings').value.options.provider, provider);
    assert.equal(section('Active').options.provider, undefined);
    assert.equal(section('Projects').hiddenProjectKey, provider === 'pi-chat' ? 'remote:inbox-project' : undefined);
    assert.deepEqual(section('Recent').options.workspaceKeys, provider === 'pi-chat' ? [target.key, workspace('remote', 'inbox-worktree').key] : undefined);
    const tabs = nodes.filter(node => node.props.accessibilityRole === 'tab');
    assert.ok(tabs.every(tab => tab.props.style.flex === 1 && tab.props.style.alignItems === 'center'));
    assert.equal(tabs.filter(tab => tab.props.accessibilityState.selected).length, 1);
    tabs.find(tab => !tab.props.accessibilityState.selected).props.onPress();
    assert.deepEqual(selections, [provider === 'pi-chat' ? 'pi' : 'pi-chat']);
  }
});

test('Project archive is shared by both tabs and starts collapsed below Recent without changing shortcuts', async () => {
  const key = 'remote:other-project';
  const chat = renderSidebar();
  await chat.nodes.find(node => node.type === 'Projects').props.archive.toggle(key, false);
  assert.deepEqual(chat.saved, [[{ ...chat.providerValues, archivedProjectKeys: [key] }, 'rev']]);
  for (const provider of ['pi-chat', 'pi']) {
    const view = renderSidebar({ provider, archivedProjectKeys: [key] });
    const header = view.nodes.find(node => node.props.label === 'Archived projects · 1');
    assert.ok(view.nodes.indexOf(header) > view.nodes.findIndex(node => node.type === 'Recent'));
    assert.equal(header.props.open, false);
    assert.equal(view.nodes.some(node => node.type === 'ArchivedProject'), false);
    header.props.toggle();
    assert.deepEqual(view.folds, [[`provider:${provider}:archived-projects`, true]]);
    const opened = renderSidebar({ provider, archivedProjectKeys: [key], archiveOpen: true });
    assert.equal(opened.nodes.find(node => node.type === 'ArchivedProject').props.projectKey, key);
    for (const section of ['Pinned', 'Active', 'Recent']) {
      const props = nodes => nodes.find(node => node.type === section).props;
      assert.deepEqual(props(view.nodes).options, props(renderSidebar({ provider }).nodes).options);
    }
    await opened.nodes.find(node => node.type === 'Projects').props.archive.toggle(key, true);
    assert.deepEqual(opened.saved, [[{ ...opened.providerValues, archivedProjectKeys: [] }, 'rev']]);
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

test('New Chat and the project plus open separate workspaces in their respective targets', async () => {
  const newChat = x => x.nodes.find(node => node.props.accessibilityLabel === 'New conversation');
  const chat = renderSidebar();
  const button = newChat(chat);
  assert.equal(button.props.style.alignSelf, 'stretch');
  assert.equal(button.props.style.minHeight, 28);
  const compactButton = newChat(renderSidebar({ compact: true }));
  assert.equal(compactButton.props.style.minHeight + compactButton.props.hitSlop.top + compactButton.props.hitSlop.bottom, 44);
  assert.equal(compactButton.props.style.minHeight, 36);
  button.props.onPress();
  button.props.onPress();
  await flush();
  assert.deepEqual(chat.clients, ['remote']);
  assert.deepEqual(chat.requests, [['models', 'pi-chat'], ['new-workspace', {
    source: { kind: 'directory', path: '/inbox', projectId: 'inbox-project' },
    background: false, agent: { cwd: '/inbox', config: { provider: 'pi-chat/default' } },
  }]]);
  assert.deepEqual(chat.opened, [workspace('remote', 'new-workspace')]);
  const work = renderSidebar({ provider: 'pi' });
  newChat(work).props.onPress();
  await flush();
  assert.deepEqual(work.requests, [['models', 'pi'], ['new-workspace', {
    source: { kind: 'directory', path: '/work', projectId: 'work-project' },
    background: false, agent: { cwd: '/work', config: { provider: 'pi/default' } },
  }]]);
  assert.deepEqual(work.opened, [workspace('work-host', 'new-workspace')]);
  for (const [sidebar, provider, host] of [[work, 'pi', 'work-host'], [chat, 'pi-chat', 'remote']]) {
    const clickedProject = { hostId: 'project-host', projectId: 'clicked-project', directory: '/clicked-project' };
    await sidebar.nodes.find(node => node.type === 'ConversationSettings').props.value.startConversation.run(clickedProject);
    assert.deepEqual(sidebar.clients, [host, 'project-host']);
    assert.deepEqual(sidebar.requests.slice(2), [['models', provider], creationRequest(clickedProject, `${provider}/default`)]);
    assert.deepEqual(sidebar.opened, [workspace(host, 'new-workspace'), workspace('project-host', 'new-workspace')]);
  }
  const unconfigured = renderSidebar({ configured: false });
  assert.deepEqual(unconfigured.nodes.find(node => node.type === 'Recent').props.options.workspaceKeys, []);
  assert.equal(unconfigured.nodes.find(node => node.type === 'Projects').props.hiddenProjectKey, undefined);
  newChat(unconfigured).props.onPress();
  assert.deepEqual(unconfigured.opened, ['settings']);
  assert.deepEqual(unconfigured.requests, []);

  const unconfiguredWork = renderSidebar({ provider: 'pi', workWorkspace: null });
  newChat(unconfiguredWork).props.onPress();
  assert.deepEqual(unconfiguredWork.opened, ['settings']);
  assert.deepEqual(unconfiguredWork.requests, []);

  const missingWork = renderSidebar({ provider: 'pi', workWorkspace: { hostId: 'offline', workspaceId: 'work' } });
  newChat(missingWork).props.onPress();
  assert.deepEqual(missingWork.opened, []);
  assert.deepEqual(missingWork.requests, []);
});

test('project plus can open a tab on either provider without changing New Chat', async () => {
  const ref = workspace('remote', 'clicked-workspace');
  const project = { ref, hostId: ref.hostId, projectId: 'clicked-project', directory: '/clicked' };
  for (const provider of ['pi-chat', 'pi']) {
    const { nodes, requests, opened } = renderSidebar({ provider, projectPlusAction: 'new-tab' });
    await nodes.find(node => node.type === 'ConversationSettings').props.value.startConversation.run(project);
    assert.deepEqual(requests, [['models', provider], ['new-tab', ref.id, { config: { provider: `${provider}/default` } }]]);
    assert.deepEqual(opened, [{ kind: 'agent', hostId: ref.hostId, id: 'new-agent', key: JSON.stringify([ref.hostId, 'new-agent']) }]);
    nodes.find(node => node.props.accessibilityLabel === 'New conversation').props.onPress();
    await flush();
    assert.equal(requests.at(-1)[0], 'new-workspace');
    assert.equal(opened.at(-1).kind, 'workspace');
  }
});

test('changing the shared project plus action preserves the default workspaces and archive', async () => {
  const { settingsNodes, saved, providerValues } = renderSidebar({ archivedProjectKeys: ['archived'] });
  const select = settingsNodes.find(node => node.type === 'SettingsSelect' && node.props.label === 'Project + action').props;
  assert.equal(select.value, 'new-workspace');
  assert.deepEqual(select.options.map(option => option.value), ['new-workspace', 'new-tab']);
  select.onValueChange('unknown');
  assert.deepEqual(saved, []);
  select.onValueChange('new-tab');
  await flush();
  assert.deepEqual(saved, [[{ ...providerValues, projectPlusAction: 'new-tab' }, 'rev']]);
});

test('each picker lists projects, including empty ones, and saves an independent project target', async () => {
  const empty = { hostId: 'remote', projectId: 'empty-project' };
  const emptyKey = JSON.stringify([empty.hostId, empty.projectId]);
  const inboxKey = JSON.stringify(['remote', 'inbox-project']);
  const workKey = JSON.stringify(['work-host', 'work-project']);
  for (const [index, field, legacy, expected] of [
    [0, 'chatProject', 'chatWorkspace', inboxKey],
    [1, 'workProject', 'workWorkspace', workKey],
  ]) {
    const { settingsNodes, saved, providerValues } = renderSidebar({ archivedProjectKeys: ['archived'] });
    const select = settingsNodes.filter(node => node.type === 'SettingsSelect')[index].props;
    assert.equal(select.value, expected);
    assert.deepEqual(select.options.map(option => option.value), ['', inboxKey, workKey, emptyKey]);
    select.onValueChange(emptyKey);
    await flush();
    assert.deepEqual(saved, [[{ ...providerValues, [field]: empty, [legacy]: null }, 'rev']]);
  }
});

test('New Chat uses the selected project root even without a workspace, and respects an explicitly cleared selection', async () => {
  const empty = { hostId: 'remote', projectId: 'empty-project' };
  const select = sidebar => sidebar.nodes.find(node => node.props.accessibilityLabel === 'New conversation').props;
  const chat = renderSidebar({ chatProject: empty });
  select(chat).onPress();
  await flush();
  assert.deepEqual(chat.requests, [['models', 'pi-chat'], creationRequest({ ...empty, directory: '/empty' }, 'pi-chat/default')]);
  assert.equal(chat.nodes.find(node => node.type === 'Projects').props.hiddenProjectKey, 'remote:empty-project');
  const cleared = renderSidebar({ chatProject: null });
  select(cleared).onPress();
  assert.deepEqual(cleared.opened, ['settings']);
  assert.deepEqual(cleared.requests, []);
});

test('a legacy worktree target resolves to the project root', async () => {
  const sidebar = renderSidebar({ provider: 'pi', workWorkspace: { hostId: 'remote', workspaceId: 'inbox-worktree' } });
  sidebar.nodes.find(node => node.props.accessibilityLabel === 'New conversation').props.onPress();
  await flush();
  assert.deepEqual(sidebar.requests, [['models', 'pi'], creationRequest(inbox, 'pi/default')]);
});

test('saved Chats and archive settings remain valid without a Work workspace', () => {
  const { providerSidebarSettings } = load('../shared/settings.ts', { '@getpaseo/plugin': { defineSettings: def => def }, zod: require('zod') });
  const values = { chatWorkspace: { hostId: 'remote', workspaceId: 'inbox' }, archivedProjectKeys: ['archived'] };
  assert.deepEqual(providerSidebarSettings.schema.parse(values), { ...values, workWorkspace: null, projectPlusAction: 'new-workspace' });
});
