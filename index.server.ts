import { deleteConversation, renameConversation } from './shared/conversation-actions';
import { deleteConfirmedConversation, renameSourceConversation } from './server/conversation-actions';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import { organization, hostOrganizations, displayPreferences, projectAppearance, sidebarTabs, pinnedConversations, providerSidebarSettings, workspaceRouting } from './shared/settings';
import {WorkspaceRouter} from './server/workspace-routing';
import { hostContext, transcriptSearch } from './shared/host-context';
import { openWarmChat } from './shared/warm-chat-rpc';
import { WarmChats } from './server/warm-chats';
import { pluginEnabled } from './server/plugins';
export default function contribute(server: PluginServerContext) {
  server.handle(deleteConversation, deleteConfirmedConversation);
  server.handle(renameConversation, renameSourceConversation);
  server.registerSettings(sidebarTabs);
  server.registerSettings(organization);
  server.registerSettings(projectAppearance);
  server.registerSettings(displayPreferences);
  server.registerSettings(hostOrganizations);
  server.registerSettings(pinnedConversations);
  const warmChats = new WarmChats(server.registerSettings(providerSidebarSettings));
  server.handle(openWarmChat, async (input, { paseo }) => warmChats.open(input, (await paseo.hosts.list()).self.serverId));
  server.addHook('agent.turn.before', async ({ agent }) => { warmChats.used(agent); });
  warmChats.start();
  const router=new WorkspaceRouter(server.registerSettings(workspaceRouting));
  server.addHook('workspace.create.after',({workspace},{paseo})=>router.enqueue(()=>router.workspace(workspace,paseo)));
  server.addHook('agent.create.after',({agent},{paseo})=>router.enqueue(()=>router.agent(agent,paseo)));
  server.handle(hostContext, async (_, { paseo }) => ({ hostId: (await paseo.hosts.list()).self.serverId }));
  server.handle(transcriptSearch, () => ({ enabled: pluginEnabled('transcript-search') }));
  return async () => { await Promise.all([warmChats.close(), router.close()]); };
}
