import { getPaseoClient, useHosts, useProjects, useRpc, useSettings, useWorkspaces, type AgentRef, type PluginSidebarViewProps, type PluginSurfaceProps, type WorkspaceRef } from '@getpaseo/plugin/client';
import { SettingsCard, SettingsSection, SettingsSelect } from '@getpaseo/plugin/client/ui';
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { openWarmChat } from '../shared/warm-chat-rpc';
import { defaultConversationOptions, isHiddenWarmWorkspace } from '../shared/conversations';
import { displayPreferences, pinnedConversations, providerSidebarSettings } from '../shared/settings';
import { Projects } from './automatic-tree';
import { ConversationViewContext } from './conversation-view';
import { usePermissionCount } from './pending-permissions';
import { SidebarDensityProvider, useSidebarMetrics } from './density';
import { t, useAppLanguage } from './i18n';
import { pinKey, PinsContext } from './pins';
import { availableWorkspace, createConversationWorkspace, createWorkspaceConversation, openDefaultConversation, projectValue, useDefaultProject, useNewChatProject, type ConversationTarget } from './provider-conversations';
import { ActiveSection, ConversationRow, PinnedSection, RecentSection, SectionLabel, useActiveConversations } from './sidebar';
import { FeedbackPressable, Glyph } from './visuals';
import { useBranchOpen, useViewState, ViewStateProvider } from './view-state';

const tabs = [{ id: 'pi-chat', label: 'Chats' }, { id: 'pi', label: 'Work' }] as const;


export function ProviderSidebar({ view, openSettings }: { view: PluginSidebarViewProps; openSettings(): void }) {
  useAppLanguage();
  return <SidebarDensityProvider view={view}><ViewStateProvider><ProviderSections view={view} openSettings={openSettings} /></ViewStateProvider></SidebarDensityProvider>;
}

function ProviderSections({ view, openSettings }: { view: PluginSidebarViewProps; openSettings(): void }) {
  const viewState = useViewState();
  const openWarm = useRpc(openWarmChat);
  const provider = viewState?.providerTab ?? 'pi-chat';
  const chat = provider === 'pi-chat';
  const metrics = useSidebarMetrics();
  const display = useSettings(displayPreferences);
  const prefs = display.status === 'ready' ? display.values : undefined;
  const settings = useSettings(providerSidebarSettings);
  const values = settings.status === 'ready' ? settings.values : undefined;
  const project = values?.[chat ? 'chatProject' : 'workProject'];
  const legacy = values?.[chat ? 'chatWorkspace' : 'workWorkspace'] ?? null;
  const projectPlusOpensTab = settings.status === 'ready' && settings.values.projectPlusAction === 'new-tab';
  const hosts = useHosts();
  const online = hosts.filter(host => host.status === 'online').map(host => host.serverId);
  const { ref: targetRef, directory, configured } = useNewChatProject(project, legacy, online);
  const chatProjectKey = chat ? targetRef?.key : undefined;
  const chatProjectWorkspaces = useWorkspaces({
    hosts: online,
    where: workspace => chatProjectKey !== undefined && workspace.project.key === chatProjectKey && availableWorkspace(workspace) && !isHiddenWarmWorkspace(workspace),
  });
  const pins = useSettings(pinnedConversations);
  const items = pins.status === 'ready' ? pins.values.items : [];
  const keys = new Set(items.map(item => pinKey(item.hostId, item.agentId)));
  const active = useActiveConversations(defaultConversationOptions, view.layout.compact);
  const recentExcluded = new Set(metrics.showPinned ? keys : undefined);
  for (const ref of active.rows) recentExcluded.add(pinKey(ref.hostId, ref.id));
  const pinState = {
    keys,
    isPinned: (ref: AgentRef) => keys.has(pinKey(ref.hostId, ref.id)),
    toggle: (ref: AgentRef) => pins.status === 'ready' ? pins.save({ items: keys.has(pinKey(ref.hostId, ref.id))
      ? items.filter(item => item.hostId !== ref.hostId || item.agentId !== ref.id)
      : [{ hostId: ref.hostId, agentId: ref.id }, ...items] }, pins.revision) : Promise.resolve(false),
  };
  const pending = useRef(false);
  const savingArchive = useRef(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveOpen, setArchiveOpen] = useBranchOpen(`provider:${provider}:archived-projects`, false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = view.theme.colors;
  const options = { ...defaultConversationOptions, permissionCount: usePermissionCount(), showCounts: prefs?.showCounts ?? true, loadingColor: prefs?.loadingColor, loadingEffect: prefs?.loadingEffect, provider };
  const recentOptions = chat ? { ...options, workspaceKeys: chatProjectWorkspaces.map(workspace => workspace.key) } : options;
  const prefix = `provider:${provider}`;
  const row = (section: string, shortcut = true) => (reference: AgentRef) => <ConversationRow key={`${section}:${reference.key}`} reference={reference} view={view} shortcut={shortcut} moving={false} select={() => {}} detailed={(viewState?.titleLines ?? metrics.titleLines) === 2} loadingColor={options.loadingColor} loadingEffect={options.loadingEffect} serverLabel={hosts.length > 1 && prefs?.showServer ? hosts.find(host => host.serverId === reference.hostId)?.label : undefined} />;

  async function toggleProjectArchive(key: string, archived: boolean) {
    if (savingArchive.current || settings.status !== 'ready') return;
    savingArchive.current = true;
    setArchiveBusy(true);
    setError(null);
    try {
      const keys = new Set(settings.values.archivedProjectKeys);
      if (archived) keys.delete(key); else keys.add(key);
      if (!await settings.save({ ...settings.values, archivedProjectKeys: [...keys] }, settings.revision)) {
        await settings.reload();
        setError(t('Could not save project archive. Try again.'));
      }
    } catch {
      setError(t('Could not save project archive. Try again.'));
    } finally {
      savingArchive.current = false;
      setArchiveBusy(false);
    }
  }

  async function start(target: ConversationTarget, existing?: WorkspaceRef, useWarmSlot = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const client = getPaseoClient(target.hostId);
      if (existing) {
        view.navigation.openAgent(await createWorkspaceConversation(client, existing, provider));
      } else {
        view.navigation.openWorkspace(await (useWarmSlot
          ? openDefaultConversation(client, target, provider, openWarm)
          : createConversationWorkspace(client, target, provider)));
      }
    } catch (cause) {
      setError(`${t('Could not create a conversation.')} ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <PinsContext.Provider value={pinState}><View style={{ flex: 1, minHeight: 0 }}>
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, paddingHorizontal: metrics.inset }}>
      {tabs.map(tab => <FeedbackPressable key={tab.id} theme={view.theme} accessibilityRole="tab" accessibilityState={{ selected: tab.id === provider }} onPress={() => { viewState?.setProviderTab(tab.id); setError(null); }} style={{ minHeight: view.layout.compact ? 44 : metrics.toolbar, flex: 1, minWidth: 0, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: tab.id === provider ? c.surface2 : c.surface1 }}><Text numberOfLines={1} style={{ color: c.foreground, fontSize: metrics.text, textAlign: 'center' }}>{t(tab.label)}</Text></FeedbackPressable>)}
    </View>
    <FeedbackPressable theme={view.theme} accessibilityRole="button" accessibilityLabel={t('New conversation')} accessibilityState={{ busy }} disabled={busy} hitSlop={view.layout.compact ? { top: 4, bottom: 4 } : undefined} onPress={() => {
      if (targetRef && directory) void start({ hostId: targetRef.hostId, projectId: targetRef.id, directory }, undefined, true);
      else if (configured) setError(t('The project for new chats is unavailable. Check its connection or choose another project in settings.'));
      else openSettings();
    }} style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: view.layout.compact ? 36 : metrics.toolbar, marginHorizontal: metrics.inset, marginVertical: 4, paddingHorizontal: 8, backgroundColor: c.surface1 }}><Glyph name="plus" size={15} color={c.foregroundMuted} /><Text style={{ color: c.foreground, fontSize: metrics.text, fontWeight: '500' }}>{t('New conversation')}</Text></FeedbackPressable>
    {busy && <Text accessibilityLiveRegion="polite" style={{ color: c.foregroundMuted, padding: metrics.inset }}>{t('Creating conversation…')}</Text>}
    {error && <Text accessibilityRole="alert" style={{ color: c.statusDanger, padding: metrics.inset }}>{error}</Text>}
    <ScrollView contentContainerStyle={{ paddingHorizontal: metrics.inset, paddingBottom: 8 }}>
      <ActiveSection view={view} options={defaultConversationOptions} active={active} row={row('active')} stateKey="provider:active" defaultOpen />
      {metrics.showPinned && <PinnedSection view={view} options={options} items={items} row={row('pinned')} stateKey={`${prefix}:pinned`} />}
      <SectionLabel view={view} label={t('Projects')} />
      <ConversationViewContext.Provider value={{ options, foldersForHost: () => [], unfiledOrder: () => [], startConversation: { busy, run: project => start(project, projectPlusOpensTab ? project.ref : undefined) } }}>
        <Projects key={provider} hosts={online} view={view} row={row('project', false)} hiddenProjectKey={chatProjectKey}
          archive={settings.status === 'ready' ? { keys: new Set(settings.values.archivedProjectKeys), busy: archiveBusy, toggle: toggleProjectArchive } : undefined}
          renderSections={(projects, archived) => <>
            {projects}
            {prefs?.showRecent !== false && <RecentSection view={view} options={recentOptions} row={row('recent')} excluded={recentExcluded} limit={prefs?.recentLimit ?? 10} stateKey={`${prefix}:recent`} />}
            {archived.length > 0 && <>
              <SectionLabel view={view} label={`${t('Archived projects')} · ${archived.length}`} open={archiveOpen} toggle={() => setArchiveOpen(!archiveOpen)} />
              {archiveOpen && archived}
            </>}
          </>}
        />
      </ConversationViewContext.Provider>
    </ScrollView>
  </View></PinsContext.Provider>;
}

export function ProviderSidebarSettings({ theme }: PluginSurfaceProps) {
  useAppLanguage();
  const hosts = useHosts();
  const projects = useProjects({ orderBy: 'displayName', groupBy: project => ({
    key: projectValue({ hostId: project.ref.hostId, projectId: project.ref.id }),
    title: `${project.displayName} · ${project.rootPath}${hosts.length > 1 ? ` (${hosts.find(host => host.serverId === project.hostId)?.label ?? project.hostId})` : ''}`,
  }) });
  const settings = useSettings(providerSidebarSettings);
  const values = settings.status === 'ready' ? settings.values : undefined;
  const chatProject = useDefaultProject(values?.chatProject, values?.chatWorkspace ?? null);
  const workProject = useDefaultProject(values?.workProject, values?.workWorkspace ?? null);
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const options = [{ value: '', label: t('Not configured') }, ...projects.map(project => ({ value: project.key, label: project.title ?? project.key }))];
  const optionsFor = (value: string) => options.some(option => option.value === value) ? options : [...options, { value, label: t('Saved project is unavailable') }];
  const chatValue = chatProject ? projectValue(chatProject) : values?.chatProject === undefined && values?.chatWorkspace ? 'unavailable' : '';
  const workValue = workProject ? projectValue(workProject) : values?.workProject === undefined && values?.workWorkspace ? 'unavailable' : '';
  const projectPlusValue = settings.status === 'ready' ? settings.values.projectPlusAction : 'new-workspace';
  async function save(field: 'chatProject' | 'workProject' | 'projectPlusAction', value: string) {
    if (pending.current || settings.status !== 'ready') return;
    const values = { ...settings.values };
    if (field === 'projectPlusAction') {
      if (value !== 'new-workspace' && value !== 'new-tab') return;
      values.projectPlusAction = value;
    } else {
      const ref = projects.find(project => project.key === value)?.items[0];
      if (value && !ref) return;
      values[field] = ref ? { hostId: ref.hostId, projectId: ref.id } : null;
      values[field === 'chatProject' ? 'chatWorkspace' : 'workWorkspace'] = null;
    }
    pending.current = true;
    setSaving(true);
    setError(false);
    try {
      const saved = await settings.save(values, settings.revision);
      if (!saved) { setError(true); await settings.reload(); }
    } catch { setError(true); }
    finally { pending.current = false; setSaving(false); }
  }
  const settingsError = settings.status === 'error' || settings.status === 'invalid' ? settings.error : null;
  const message = error ? t('Could not save settings. Check the connection and try again.') : settingsError;
  return <SettingsSection title={t('Chats and Work')}><SettingsCard><SettingsSelect
    label={t('Default project · Chats')}
    hint={t('New Chat creates a separate workspace in the project directory. On Chats, that project appears in Recent instead of Projects.')}
    value={chatValue} options={optionsFor(chatValue)} disabled={saving || settings.status !== 'ready'}
    onValueChange={key => { void save('chatProject', key); }}
  /><SettingsSelect
    label={t('Default project · Work')}
    hint={t('New Chat creates a separate workspace in the project directory. The project stays in Projects as usual.')}
    value={workValue} options={optionsFor(workValue)} disabled={saving || settings.status !== 'ready'}
    onValueChange={key => { void save('workProject', key); }}
  /><SettingsSelect
    label={t('Project + action')}
    hint={t('Applies to Chats and Work. New Chat always opens a separate workspace.')}
    value={projectPlusValue} options={[{ value: 'new-workspace', label: t('Separate workspace') }, { value: 'new-tab', label: t('Tab in the existing workspace') }]} disabled={saving || settings.status !== 'ready'}
    onValueChange={value => { void save('projectPlusAction', value); }}
  /></SettingsCard>
  {message && <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{message}</Text>}
  </SettingsSection>;
}
