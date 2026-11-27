import { getPaseoClient, useHosts, useSettings, useWorkspaces, type AgentRef, type PluginSidebarViewProps, type PluginSurfaceProps, type WorkspaceRef } from '@getpaseo/plugin/client';
import { SettingsCard, SettingsSection, SettingsSelect } from '@getpaseo/plugin/client/ui';
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { defaultConversationOptions } from '../shared/conversations';
import { displayPreferences, pinnedConversations, providerSidebarSettings } from '../shared/settings';
import { Projects } from './automatic-tree';
import { ConversationViewContext } from './conversation-view';
import { SidebarDensityProvider, useSidebarMetrics } from './density';
import { t, useAppLanguage } from './i18n';
import { pinKey, PinsContext } from './pins';
import { createProviderConversation, type SidebarProvider } from './provider-conversations';
import { ActiveSection, ConversationRow, PinnedSection, RecentSection, SectionLabel, useActiveConversations } from './sidebar';
import { FeedbackPressable, Glyph } from './visuals';
import { useViewState, ViewStateProvider } from './view-state';

const tabs = [{ id: 'pi-chat', label: 'Chats' }, { id: 'pi', label: 'Work' }] as const;
const workspaceKey = (target: { hostId: string; workspaceId: string } | null) => target ? JSON.stringify([target.hostId, target.workspaceId]) : '';
const availableWorkspace = (workspace: { background: boolean; archivingAt: string | null }) => !workspace.background && !workspace.archivingAt;

export function ProviderSidebar({ view, openSettings }: { view: PluginSidebarViewProps; openSettings(): void }) {
  useAppLanguage();
  return <SidebarDensityProvider view={view}><ViewStateProvider><ProviderSections view={view} openSettings={openSettings} /></ViewStateProvider></SidebarDensityProvider>;
}

function ProviderSections({ view, openSettings }: { view: PluginSidebarViewProps; openSettings(): void }) {
  const viewState = useViewState();
  const provider = viewState?.providerTab ?? 'pi-chat';
  const chat = provider === 'pi-chat';
  const metrics = useSidebarMetrics();
  const display = useSettings(displayPreferences);
  const prefs = display.status === 'ready' ? display.values : undefined;
  const settings = useSettings(providerSidebarSettings);
  const target = settings.status === 'ready' ? settings.values.chatWorkspace : null;
  const targetKey = workspaceKey(target);
  const hosts = useHosts();
  const online = hosts.filter(host => host.status === 'online').map(host => host.serverId);
  const [chatWorkspace] = useWorkspaces({ hosts: online, where: workspace => workspace.ref.key === targetKey && availableWorkspace(workspace) });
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = view.theme.colors;
  const options = { ...defaultConversationOptions, showCounts: prefs?.showCounts ?? true, loadingColor: prefs?.loadingColor, loadingEffect: prefs?.loadingEffect, provider };
  const prefix = `provider:${provider}`;
  const row = (section: string, shortcut = true) => (reference: AgentRef) => <ConversationRow key={`${section}:${reference.key}`} reference={reference} view={view} shortcut={shortcut} moving={false} select={() => {}} detailed={(viewState?.titleLines ?? metrics.titleLines) === 2} loadingColor={options.loadingColor} loadingEffect={options.loadingEffect} serverLabel={hosts.length > 1 && prefs?.showServer ? hosts.find(host => host.serverId === reference.hostId)?.label : undefined} />;

  async function start(workspace: WorkspaceRef, selected: SidebarProvider) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const agent = await createProviderConversation(getPaseoClient(workspace.hostId), workspace, selected);
      view.navigation.openAgent(agent);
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
    {chat && <FeedbackPressable theme={view.theme} accessibilityRole="button" accessibilityLabel={t('New conversation')} accessibilityState={{ busy }} disabled={busy} onPress={() => {
      if (chatWorkspace) void start(chatWorkspace, provider);
      else if (!target) openSettings();
      else setError(t('The workspace for new chats is unavailable. Check its connection or choose another workspace in settings.'));
    }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, minHeight: view.layout.compact ? 44 : metrics.toolbar }}><Glyph name="plus" size={15} color={c.foregroundMuted} /><Text style={{ color: c.foreground, fontSize: metrics.text }}>{t('New conversation')}</Text></FeedbackPressable>}
    {error && <Text accessibilityRole="alert" style={{ color: c.statusDanger, padding: metrics.inset }}>{error}</Text>}
    <ScrollView contentContainerStyle={{ paddingHorizontal: metrics.inset, paddingBottom: 8 }}>
      {metrics.showPinned && <PinnedSection view={view} options={options} items={items} row={row('pinned')} stateKey={`${prefix}:pinned`} />}
      <SectionLabel view={view} label={t('Projects')} />
      <ConversationViewContext.Provider value={{ options, foldersForHost: () => [], unfiledOrder: () => [], startConversation: { busy, run: workspace => { void start(workspace, provider); } } }}>
        <Projects hosts={online} view={view} row={row('project', false)} hiddenWorkspaceKey={chat ? targetKey : undefined} />
      </ConversationViewContext.Provider>
      <ActiveSection view={view} options={defaultConversationOptions} active={active} row={row('active')} stateKey="provider:active" defaultOpen />
      {prefs?.showRecent !== false && <RecentSection view={view} options={options} row={row('recent')} excluded={recentExcluded} limit={prefs?.recentLimit ?? 10} stateKey={`${prefix}:recent`} />}
    </ScrollView>
  </View></PinsContext.Provider>;
}

export function ProviderSidebarSettings({ theme }: PluginSurfaceProps) {
  useAppLanguage();
  const hosts = useHosts();
  const workspaces = useWorkspaces({ where: availableWorkspace, orderBy: ['projectDisplayName', 'asc'], groupBy: workspace => ({
    key: workspace.ref.key,
    title: `${workspace.projectDisplayName} · ${workspace.directory} (${hosts.find(host => host.serverId === workspace.hostId)?.label ?? workspace.hostId})`,
  }) });
  const settings = useSettings(providerSidebarSettings);
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const value = settings.status === 'ready' ? workspaceKey(settings.values.chatWorkspace) : '';
  const options = [{ value: '', label: t('Not configured') }, ...workspaces.map(workspace => ({ value: workspace.key, label: workspace.title ?? workspace.key }))];
  if (value && !options.some(option => option.value === value)) options.push({ value, label: t('Saved workspace is unavailable') });
  async function save(key: string) {
    if (pending.current || settings.status !== 'ready') return;
    const ref = workspaces.find(workspace => workspace.key === key)?.items[0];
    if (key && !ref) return;
    pending.current = true;
    setSaving(true);
    setError(false);
    try {
      const saved = await settings.save({ chatWorkspace: ref ? { hostId: ref.hostId, workspaceId: ref.id } : null }, settings.revision);
      if (!saved) { setError(true); await settings.reload(); }
    } catch { setError(true); }
    finally { pending.current = false; setSaving(false); }
  }
  return <SettingsSection title={t('Chats and Work')}><SettingsCard><SettingsSelect
    label={t('Workspace for new chats')}
    hint={t('New Chat adds a conversation to this workspace. It is hidden from Projects on the Chats tab.')}
    value={value} options={options} disabled={saving || settings.status !== 'ready'}
    onValueChange={key => { void save(key); }}
  /></SettingsCard>
  {(error || settings.status === 'error' || settings.status === 'invalid') && <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{error ? t('Could not save settings. Check the connection and try again.') : settings.status === 'error' || settings.status === 'invalid' ? settings.error : null}</Text>}
  </SettingsSection>;
}
