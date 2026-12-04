export type WarmChatProvider = 'pi-chat' | 'pi';
export const warmChatMarker = 'conversation-hub.warmChat';

type WarmChatState = { provider: WarmChatProvider; projectId: string; hidden: boolean };

export function warmChatState(entity: { metadata?: unknown }): WarmChatState | null {
  const metadata = entity.metadata;
  if (!metadata || typeof metadata !== 'object' || !(warmChatMarker in metadata)) return null;
  const state = metadata[warmChatMarker];
  if (!state || typeof state !== 'object' || !('provider' in state) || !('projectId' in state) || !('hidden' in state)) return null;
  const { provider, projectId, hidden } = state;
  if ((provider !== 'pi' && provider !== 'pi-chat') || typeof projectId !== 'string' || typeof hidden !== 'boolean') return null;
  return { provider, projectId, hidden };
}

export function isHiddenWarmChat(entity: { metadata?: unknown }) {
  return warmChatState(entity)?.hidden === true;
}

// Workspace metadata is present in 0.19 clients, but not declared by the 0.18 SDK.
export function isHiddenWarmWorkspace(workspace: { id: string }) {
  return 'metadata' in workspace && isHiddenWarmChat(workspace);
}

/** Presentation-only query policy shared by manual and automatic trees. */
export type SortBy = 'activity' | 'created' | 'title' | 'manual';
export type ConversationFilter = 'all' | 'running' | 'attention' | 'errors';
export interface ConversationOptions { permissionCount?(agent: { hostId: string; id: string }): number; provider?: string; members?: readonly {hostId:string;agentId:string}[]; parents?: ReadonlySet<string>; pinned?: ReadonlySet<string>; showCounts?: boolean; loadingColor?: string; collapseVersion?: number; allCollapsed?: boolean; freshFolderId?: string; loadingEffect?: 'spinner' | 'orbit' | 'pulse' | 'dots' | 'bars'; sortBy: SortBy; sortDirection: 'asc' | 'desc'; filter: ConversationFilter; search: string; workspaceKeys?: readonly string[] }
export interface ConversationSnapshot { provider?: string; id: string; hostId: string; title: string | null; status: string; createdAt: string; lastActivityAt: string; requiresAttention: boolean; attentionReason: string | null; workspace?: { key: string }; background?: boolean; metadata?: Readonly<Record<string, unknown>>; parentAgent?: { key: string } | null }
export const defaultConversationOptions: ConversationOptions = { sortBy: 'activity', sortDirection: 'desc', filter: 'all', search: '' };
// A prompt that opens with a pasted session id would spend a whole title line on it; search still sees the full title.
const leadingIds = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[\s,，:：;；、.。-]*)+/i;
export const shownTitle = (title: string) => title.replace(leadingIds, '').trim() || title;
export function matchesConversation(agent: ConversationSnapshot, options: ConversationOptions): boolean {
  // Background agents are helpers Paseo keeps out of tabs and lists; orchestrator runs would bury real conversations.
  if (agent.background || isHiddenWarmChat(agent) || (options.provider !== undefined && agent.provider !== options.provider)) return false;
  // Subtasks sit under their visible parent conversation; search and status filters still find them directly.
  if (options.parents && agent.parentAgent && options.parents.has(agent.parentAgent.key) && !options.search.trim() && options.filter === 'all') return false;
  if (options.members && !options.members.some(member => member.hostId === agent.hostId && member.agentId === agent.id)) return false;
  if (options.workspaceKeys && (!agent.workspace || !options.workspaceKeys.includes(agent.workspace.key))) return false;
  if (options.search.trim() && !(agent.title || 'Untitled conversation').toLocaleLowerCase().includes(options.search.trim().toLocaleLowerCase())) return false;
  const awaitingReply = agent.attentionReason === 'permission' || (options.permissionCount?.(agent) ?? 0) > 0;
  if (options.filter === 'running') return !awaitingReply && (agent.status === 'running' || agent.status === 'initializing');
  if (options.filter === 'attention') return agent.requiresAttention || awaitingReply;
  if (options.filter === 'errors') return agent.status === 'error' || agent.attentionReason === 'error';
  return true;
}
const isRunning = (agent: ConversationSnapshot) => agent.status === 'running' || agent.status === 'initializing';
export function conversationOrder(options: ConversationOptions, order: readonly string[] = [], ownerHost?: string) {
  const ranks = new Map(order.map((id, index) => [id, index]));
  const rank = (agent: ConversationSnapshot) => {
    const id = !ownerHost || ownerHost === agent.hostId ? agent.id : `host-agent:${JSON.stringify([agent.hostId, agent.id])}`;
    return ranks.get(id) ?? Number.MAX_SAFE_INTEGER;
  };
  return (a: ConversationSnapshot, b: ConversationSnapshot): number => {
    if (options.sortBy === 'manual') {
      const rankA = rank(a), rankB = rank(b);
      if (rankA !== rankB) return rankA - rankB;
      return a.id.localeCompare(b.id);
    }
    if (options.sortBy === 'activity') {
      // A running conversation's last activity moves on every message, so several running ones would keep swapping.
      // Running ones count as the newest activity and keep their creation order among themselves.
      const runningA = isRunning(a), runningB = isRunning(b);
      if (runningA !== runningB) return (runningA ? -1 : 1) * (options.sortDirection === 'desc' ? 1 : -1);
      if (runningA) { const created = (a.createdAt || '').localeCompare(b.createdAt || ''); return (options.sortDirection === 'desc' ? -created : created) || a.id.localeCompare(b.id); }
    }
    let field: 'title' | 'createdAt' | 'lastActivityAt' = 'lastActivityAt';
    if (options.sortBy === 'title') field = 'title';
    else if (options.sortBy === 'created') field = 'createdAt';
    const compared = (a[field] || '').localeCompare(b[field] || '', undefined, { numeric: true, sensitivity: 'base' });
    return (options.sortDirection === 'desc' ? -compared : compared) || a.id.localeCompare(b.id);
  };
}
