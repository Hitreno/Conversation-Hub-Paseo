import type { PluginClientContext, PluginSidebarViewProps } from '@getpaseo/plugin/client';
import { SidebarWithTabs } from './client/sidebar';
import { ProviderSidebar, ProviderSidebarSettings } from './client/provider-sidebar';
import { messages } from './client/i18n';
import { addNewChatPill } from './client/new-chat-pill';
import { AppearanceSettings, ConversationHubIcon } from './client/settings-screen';
import { ViewActionsContext } from './client/density';
import { SidebarPermissions } from './client/pending-permissions';
export default function contribute(client: PluginClientContext) {
  const actions = { openAppearanceSettings: () => client.openSettings('appearance') };
  function SidebarView(props: PluginSidebarViewProps) {
    return <ViewActionsContext.Provider value={actions}><SidebarPermissions><SidebarWithTabs {...props} /></SidebarPermissions></ViewActionsContext.Provider>;
  }
  const openProviderSettings = () => client.openSettings('provider-sidebar');
  function ProviderView(view: PluginSidebarViewProps) {
    return <SidebarPermissions><ProviderSidebar view={view} openSettings={openProviderSettings} /></SidebarPermissions>;
  }
  const cleanup = [
    client.addSettingsScreen({ id: 'appearance', title: messages.message('settingsTitle'), icon: ConversationHubIcon, Component: AppearanceSettings }),
    client.addSidebarView({ id: 'folders', title: messages.message('viewTitle'), description: messages.message('viewDescription'), Component: SidebarView }),
    client.addSettingsScreen({ id: 'provider-sidebar', title: messages.message('providerSettingsTitle'), icon: ConversationHubIcon, Component: ProviderSidebarSettings }),
    client.addSidebarView({ id: 'provider-sidebar', title: messages.message('providerViewTitle'), description: messages.message('providerViewDescription'), Component: ProviderView }),
    addNewChatPill(client, openProviderSettings),
  ];
  return async () => { for (const dispose of cleanup) await dispose(); };
}
