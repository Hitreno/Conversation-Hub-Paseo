import { useProject, useProjects, useWorkspace } from '@getpaseo/plugin/client';
import type { AgentRef, WorkspaceRef, getPaseoClient } from '@getpaseo/plugin/client';
import type { WarmChatRequest, WarmChatResult } from '../shared/warm-chat-rpc';

export type SidebarProvider = 'pi-chat' | 'pi';

type DefaultWorkspace = { hostId: string; workspaceId: string } | null;
type DefaultProject = { hostId: string; projectId: string } | null | undefined;

export function projectValue(target: { hostId: string; projectId: string }) {
  return JSON.stringify([target.hostId, target.projectId]);
}

export function useDefaultProject(project: DefaultProject, legacy: DefaultWorkspace) {
  const workspace = useWorkspace(project === undefined && legacy
    ? { kind: 'workspace', hostId: legacy.hostId, id: legacy.workspaceId, key: JSON.stringify([legacy.hostId, legacy.workspaceId]) }
    : '', item => item.project);
  if (project === undefined) return workspace ? { hostId: workspace.hostId, projectId: workspace.id } : null;
  return project;
}

export const availableWorkspace = (workspace: { background: boolean; archivingAt: string | null }) => !workspace.background && !workspace.archivingAt;

const missingProject = { kind: 'project', hostId: '', id: '', key: '' } as const;

export function useNewChatProject(project: DefaultProject, legacy: DefaultWorkspace, online: string[]) {
  const target = useDefaultProject(project, legacy);
  const [ref] = useProjects({
    hosts: target && online.includes(target.hostId) ? [target.hostId] : [],
    where: item => item.ref.hostId === target?.hostId && item.ref.id === target.projectId,
  });
  const directory = useProject(ref ?? missingProject, item => item.rootPath);
  return {
    ref,
    directory,
    configured: !!(project === undefined ? legacy : project),
  };
}

type Paseo = ReturnType<typeof getPaseoClient>;
export type ConversationTarget = { hostId: string; projectId: string; directory: string };
export type ProjectConversationTarget = ConversationTarget & { ref: WorkspaceRef };

type ModelConfig = { provider: string };
const modelCache = new Map<string, Promise<ModelConfig>>();

async function selectModel(paseo: Paseo, provider: SidebarProvider) {
  const result = await paseo.providers.listModels(provider);
  if (result.error) throw new Error(result.error);
  const selectable = result.models?.filter(model => model.isSelectable !== false) ?? [];
  const model = selectable.find(model => model.isDefault) ?? selectable[0];
  if (!model) throw new Error('No selectable model is available for this provider.');
  return { provider: `${provider}/${model.id}` };
}

async function withProviderModel<T>(paseo: Paseo, hostId: string, provider: SidebarProvider, create: (config: ModelConfig) => Promise<T>): Promise<T> {
  const key = JSON.stringify([hostId, provider]);
  let selection = modelCache.get(key);
  if (!selection) {
    selection = selectModel(paseo, provider);
    modelCache.set(key, selection);
  }
  try {
    return await create(await selection);
  } catch (error) {
    // Refresh on the next click; never retry creation implicitly.
    if (modelCache.get(key) === selection) modelCache.delete(key);
    throw error;
  }
}

export function createConversationWorkspace(paseo: Paseo, target: ConversationTarget, provider: SidebarProvider): Promise<WorkspaceRef> {
  return withProviderModel(paseo, target.hostId, provider, async config => {
    const workspace = await paseo.workspaces.create({
      source: { kind: 'directory', projectId: target.projectId, path: target.directory },
      background: false,
      agent: { cwd: target.directory, config },
    });
    return { kind: 'workspace', hostId: target.hostId, id: workspace.id, key: JSON.stringify([target.hostId, workspace.id]) };
  });
}

type OpenWarmChat = (input: WarmChatRequest) => Promise<WarmChatResult>;

export async function openDefaultConversation(paseo: Paseo, target: ConversationTarget, provider: SidebarProvider, openWarm: OpenWarmChat): Promise<WorkspaceRef> {
  const warm = await openWarm({ hostId: target.hostId, projectId: target.projectId, provider }).catch(() => null);
  return warm
    ? { kind: 'workspace', hostId: target.hostId, id: warm.workspaceId, key: JSON.stringify([target.hostId, warm.workspaceId]) }
    : createConversationWorkspace(paseo, target, provider);
}

export function createWorkspaceConversation(paseo: Paseo, workspace: WorkspaceRef, provider: SidebarProvider): Promise<AgentRef> {
  return withProviderModel(paseo, workspace.hostId, provider, async config => {
    const agent = await paseo.workspaces.ref(workspace.id).agents.create({ config });
    return { kind: 'agent', hostId: workspace.hostId, id: agent.id, key: JSON.stringify([workspace.hostId, agent.id]) };
  });
}
