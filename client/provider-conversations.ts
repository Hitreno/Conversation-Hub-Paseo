import type { AgentRef, WorkspaceRef, getPaseoClient } from '@getpaseo/plugin/client';

export type SidebarProvider = 'pi-chat' | 'pi';

export async function createProviderConversation(paseo: ReturnType<typeof getPaseoClient>, workspace: WorkspaceRef, provider: SidebarProvider): Promise<AgentRef> {
  const result = await paseo.providers.listModels(provider);
  if (result.error) throw new Error(result.error);
  const selectable = result.models?.filter(model => model.isSelectable !== false) ?? [];
  const model = selectable.find(model => model.isDefault) ?? selectable[0];
  if (!model) throw new Error('No selectable model is available for this provider.');
  const agent = await paseo.workspaces.ref(workspace.id).agents.create({ config: { provider: `${provider}/${model.id}` } });
  return { kind: 'agent', hostId: workspace.hostId, id: agent.id, key: JSON.stringify([workspace.hostId, agent.id]) };
}
