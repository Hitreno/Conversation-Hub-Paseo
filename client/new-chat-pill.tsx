import {
  getPaseoClient, useHosts, useRpc, useSettings,
  type PluginButtonRegistration, type PluginClientContext, type PluginScreenProps,
} from '@getpaseo/plugin/client';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { providerSidebarSettings } from '../shared/settings';
import { messages, t, useAppLanguage } from './i18n';
import { openWarmChat } from '../shared/warm-chat-rpc';
import { isHiddenWarmChat } from '../shared/conversations';
import { openDefaultConversation, useNewChatProject } from './provider-conversations';

const screenId = 'new-chat';

export function addNewChatPill(client: PluginClientContext, openSettings: () => void) {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return () => {};

  // Pill actions have no settings hooks or workspace navigation. A screen supplies both.
  const removeScreen = client.addScreen({
    id: screenId, title: messages.message('newChat'),
    Component: props => <NewChatScreen {...props} openSettings={openSettings} />,
  });
  const lifetime = new AbortController();
  const pills = new Map<string, { workspaceId: string; registration: PluginButtonRegistration<ReturnType<typeof messages.message>> }>();
  let stopObserving: (() => void) | undefined;
  function remove(id: string) {
    pills.get(id)?.registration.remove();
    pills.delete(id);
  }
  function register(agent: { id: string; workspaceId?: string | null; archivedAt?: string | null; metadata?: Readonly<Record<string, unknown>> }) {
    const { id, workspaceId, archivedAt } = agent;
    if (!workspaceId || archivedAt || isHiddenWarmChat(agent)) { remove(id); return; }
    if (pills.get(id)?.workspaceId === workspaceId) return;
    remove(id);
    const registration = client.addComposerPill({
      id: screenId, workspaceId, agentId: id,
      button: {
        title: messages.message('newChat'), icon: 'MessageCirclePlus',
        behavior: { kind: 'action', onPress: () => client.openScreen({ screenId }) },
      },
    });
    pills.set(id, { workspaceId, registration });
  }

  void client.paseo.agents.list({ subscribe: {}, signal: lifetime.signal }).then(({ subscription }) => {
    if (lifetime.signal.aborted) return;
    stopObserving = subscription.subscribe({
      snapshot: ({ entries }) => {
        const ids = new Set(entries.map(({ agent }) => agent.id));
        for (const id of pills.keys()) if (!ids.has(id)) remove(id);
        for (const { agent } of entries) register(agent);
      },
      update: message => {
        if (message.type !== 'agent_update') return;
        const update = message.payload;
        if (update.kind === 'remove') remove(update.agentId);
        else register(update.agent);
      },
    });
  }).catch(error => {
    if (!lifetime.signal.aborted) console.error('Could not observe agents for the New Chat pill.', error);
  });

  return async () => {
    stopObserving?.();
    lifetime.abort();
    for (const id of pills.keys()) remove(id);
    await removeScreen();
  };
}

function NewChatScreen({ navigation, theme, openSettings }: PluginScreenProps & { openSettings(): void }) {
  useAppLanguage();
  const openWarm = useRpc(openWarmChat);
  const settings = useSettings(providerSidebarSettings);
  const values = settings.status === 'ready' ? settings.values : undefined;
  const online = useHosts().filter(host => host.status === 'online').map(host => host.serverId);
  const { ref: project, directory, configured } = useNewChatProject(
    values?.chatProject, values?.chatWorkspace ?? null, online,
  );
  const openWorkspace = navigation?.openWorkspace;
  const pending = useRef<ReturnType<typeof openDefaultConversation> | null>(null);
  const opened = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const loading = settings.status === 'loading';
  const settingsFailed = !loading && settings.status !== 'ready';
  const hostId = project?.hostId;
  const projectId = project?.id;
  const unavailable = !pending.current && configured && (!hostId || !projectId || !directory);

  useEffect(() => {
    if (!openWorkspace || opened.current) return;
    if (!pending.current) {
      if (loading || settingsFailed) return;
      if (!configured) {
        opened.current = true;
        openSettings();
        return;
      }
      if (!hostId || !projectId || !directory) return;
      // Keep one request even when the settings or project snapshots refresh.
      pending.current = Promise.resolve().then(() => openDefaultConversation(getPaseoClient(hostId), { hostId, projectId, directory }, 'pi-chat', openWarm));
    }
    let active = true;
    void pending.current.then(ref => {
      if (!active || opened.current) return;
      opened.current = true;
      openWorkspace({ workspaceId: ref.id, serverId: ref.hostId });
    }).catch(cause => {
      if (active) setError(`${t('Could not create a conversation.')} ${cause instanceof Error ? cause.message : String(cause)}`);
    });
    return () => { active = false; };
  }, [loading, settingsFailed, openWorkspace, openSettings, configured, hostId, projectId, directory, openWarm]);

  let problem = error;
  if (!problem && unavailable) problem = t('The project for new chats is unavailable. Check its connection or choose another project in settings.');
  if (!problem && (settingsFailed || !openWorkspace)) problem = t('Could not create a conversation.');
  const idleLabel = configured ? t('Creating conversation…') : t('New conversation');
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16, backgroundColor: theme.colors.surface0 }}>
    {!problem && <ActivityIndicator color={theme.colors.accent} />}
    <Text accessibilityRole={problem ? 'alert' : undefined} accessibilityLiveRegion="polite" style={{ color: problem ? theme.colors.statusDanger : theme.colors.foreground, textAlign: 'center' }}>
      {problem ?? (loading ? t('Loading…') : idleLabel)}
    </Text>
  </View>;
}
