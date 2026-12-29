/// <reference types="node" />
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createPaseoApi, type PaseoAgent, type PaseoApi } from '@getpaseo/client';
import type { PluginSettings } from '@getpaseo/plugin/server';
import { warmChatMarker, warmChatState, type WarmChatProvider } from '../shared/conversations';
import type { providerSidebarSettings } from '../shared/settings';
import { LocalHost } from './local-host';

const providers = ['pi-chat', 'pi'] as const;
const keepAliveKey = 'conversation-hub.keepAliveAt';
const keepAliveMs = 30 * 60_000;
const retryMs = 60_000;

type Settings = PluginSettings<typeof providerSidebarSettings.schema>;
type Target = { projectId: string; directory: string };
type Slot = { id: string; workspaceId: string; projectId: string; lastKeptAlive: number };
type Lane = { queue: Promise<void>; slot?: Slot; recovered: boolean; maintenanceQueued: boolean; retryAt: number };
type Host = { api: PaseoApi; hostId: string };

/** A daemon-owned lane per provider. UI opens are serialized with creation and retirement. */
export class WarmChats {
  private readonly lanes = new Map<WarmChatProvider, Lane>(providers.map(provider => [provider, {
    queue: Promise.resolve(), recovered: false, maintenanceQueued: false, retryAt: 0,
  }]));
  private host?: Promise<Host | null>;
  private timer?: ReturnType<typeof setInterval>;
  private unsubscribe?: ReturnType<Settings['subscribe']>;
  private stopped = false;

  constructor(private readonly settings: Settings, private readonly local = new LocalHost(process.env.PASEO_HOME || join(homedir(), '.paseo'))) {}

  start() {
    this.unsubscribe = this.settings.subscribe(() => { this.tick(); });
    // Do not block plugin startup on a socket: the daemon can still be bringing up its listener.
    this.timer = setInterval(() => this.tick(), retryMs);
    this.tick();
  }

  tick() {
    for (const provider of providers) this.schedule(provider);
  }

  private connect() {
    return this.host ??= this.local.client().then(client => {
      const info = client.getLastServerInfoMessage();
      if (!info?.features?.entityMetadata || !info.features.creationLifecycle) return null;
      return { hostId: info.serverId, api: createPaseoApi(client) };
    }).catch(error => { this.host = undefined; throw error; });
  }

  private enqueue<T>(provider: WarmChatProvider, action: (lane: Lane) => Promise<T>) {
    const lane = this.lanes.get(provider)!;
    const run = lane.queue.then(() => this.stopped ? null : action(lane));
    lane.queue = run.then(() => {}, () => {});
    return run;
  }

  private schedule(provider: WarmChatProvider) {
    const lane = this.lanes.get(provider)!;
    if (this.stopped || lane.maintenanceQueued) return;
    lane.maintenanceQueued = true;
    void this.enqueue(provider, async lane => {
      const host = await this.connect();
      if (!host || this.stopped) return;
      await this.reconcile(host, provider, lane, false);
    }).catch(error => console.warn('Conversation Hub warm chat:', String(error))).finally(() => { lane.maintenanceQueued = false; });
  }

  private async target(host: Host, provider: WarmChatProvider): Promise<Target | null | undefined> {
    const settings = await this.settings.read();
    if (settings.status !== 'ready') return undefined;
    const { values } = settings;
    const chat = provider === 'pi-chat';
    const explicit = chat ? values.chatProject : values.workProject;
    const legacy = chat ? values.chatWorkspace : values.workWorkspace;
    let projectId: string;
    if (explicit?.hostId === host.hostId) projectId = explicit.projectId;
    else if (explicit === undefined && legacy?.hostId === host.hostId) {
      const workspace = await host.api.workspaces.ref(legacy.workspaceId).refresh();
      if (!workspace) return undefined;
      projectId = workspace.projectId;
    } else return null;
    const { projects } = await host.api.projects.list();
    const project = projects.find(project => project.projectId === projectId);
    return project ? { projectId, directory: project.projectRootPath } : undefined;
  }

  private async recover(host: Host, provider: WarmChatProvider, lane: Lane, target: Target | null) {
    // Metadata, not a client tab or a transient turn subscription, owns the durable slot.
    let cursor: string | undefined;
    do {
      const { entries, pageInfo } = await host.api.agents.list({ filter: { includeArchived: false }, page: { limit: 200, cursor } });
      for (const { agent } of entries) {
        const state = warmChatState(agent);
        if (state?.provider !== provider) continue;
        if (!lane.slot && target?.projectId === state.projectId && this.isUnused(agent)) {
          lane.slot = { id: agent.id, workspaceId: agent.workspaceId!, projectId: state.projectId, lastKeptAlive: 0 };
        } else await this.clear(host.api, agent);
      }
      cursor = pageInfo.hasMore ? pageInfo.nextCursor ?? undefined : undefined;
    } while (cursor && !this.stopped);
    lane.recovered = !this.stopped;
  }

  private isUnused(agent: PaseoAgent) {
    // A recorded user prompt (even a rejected one) must not be hidden or reused after a missed hook.
    return agent.workspaceId && !agent.archivedAt && !agent.lastUserMessageAt && !agent.activeTurn && agent.status !== 'running' && agent.status !== 'error';
  }

  private async clear(api: PaseoApi, agent: { id: string; workspaceId?: string | null }) {
    if (agent.workspaceId) {
      const workspace = api.workspaces.ref(agent.workspaceId);
      if (warmChatState(await workspace.refresh() ?? {})) await workspace.setMetadata({ [warmChatMarker]: null });
    }
    await api.agents.ref(agent.id).setMetadata({ [warmChatMarker]: null, [keepAliveKey]: null });
  }

  private async loadSlot(api: PaseoApi, agent: PaseoAgent) {
    if (agent.capabilities.supportsStreaming) return agent;
    const ref = api.agents.ref(agent.id);
    try {
      // Querying commands loads a saved runtime without interrupting an active turn.
      const commands = await ref.commands();
      if (commands.error) throw new Error(commands.error);
    } catch (error) {
      // Pi allocates a session path at launch but doesn't write it until the first message.
      // After a daemon restart an empty slot can have a handle that cannot be resumed.
      if (!(error instanceof Error && /\bENOENT\b.*\.jsonl\b/.test(error.message))) throw error;
      return null;
    }
    const current = (await ref.refresh())?.agent;
    if (current && !current.capabilities.supportsStreaming && this.isUnused(current)) {
      // Newer daemons can return cached commands without loading a saved Pi session.
      // Retire only the marker; never delete the original conversation.
      return null;
    }
    return current ?? null;
  }

  private async reconcile(host: Host, provider: WarmChatProvider, lane: Lane, opening: boolean, requestedProject?: string) {
    const target = await this.target(host, provider);
    if (target === undefined || this.stopped || (opening && target?.projectId !== requestedProject)) return null;
    const { api } = host;
    if (!lane.recovered) await this.recover(host, provider, lane, target);
    if (lane.slot) {
      const slot = lane.slot;
      const ref = api.agents.ref(slot.id);
      const agent = (await ref.refresh().catch(error => {
        if (error instanceof Error && /^Agent not found(?::|$)/i.test(error.message)) return null;
        throw error;
      }))?.agent;
      const state = agent && warmChatState(agent);
      const workspace = agent && state && await api.workspaces.ref(slot.workspaceId).refresh();
      if (!agent || !state || !workspace || workspace.archivingAt || !this.isUnused(agent) || target?.projectId !== slot.projectId) {
        if (agent && state) await this.clear(api, agent);
        lane.slot = undefined;
      } else {
        const current = await this.loadSlot(api, agent);
        if (!current || !this.isUnused(current)) {
          await this.clear(api, current ?? agent);
          lane.slot = undefined;
        } else {
          if (opening && state.hidden) {
            await api.workspaces.ref(slot.workspaceId).setMetadata({ [warmChatMarker]: null });
            await ref.setMetadata({ [warmChatMarker]: { ...state, hidden: false } });
            slot.lastKeptAlive = Date.now();
          } else if (!agent.capabilities.supportsStreaming || Date.now() - slot.lastKeptAlive >= keepAliveMs) {
            await ref.setMetadata({ [keepAliveKey]: new Date().toISOString() });
            slot.lastKeptAlive = Date.now();
          }
          return slot;
        }
      }
    }
    if (!target || this.stopped || Date.now() < lane.retryAt) return null;
    try {
      const result = await api.providers.listModels(provider);
      if (result.error) throw new Error(result.error);
      const models = result.models?.filter(model => model.isSelectable !== false) ?? [];
      const model = models.find(model => model.isDefault) ?? models[0];
      if (this.stopped) return null;
      if (!model) {
        lane.retryAt = Date.now() + retryMs;
        return null;
      }
      const client = await this.local.client();
      // The raw response includes the initial agent; the workspace handle alone doesn't expose it.
      const marker = { [warmChatMarker]: { provider, projectId: target.projectId, hidden: !opening } };
      const created = await client.createWorkspace({
        source: { kind: 'directory', projectId: target.projectId, path: target.directory },
        ...(opening ? {} : { metadata: marker }),
        agent: { config: { provider, model: model.id, cwd: target.directory }, metadata: marker },
      });
      if (created.error || !created.workspace || !created.agent) throw new Error(created.error ?? 'Warm chat is missing its workspace or agent');
      return lane.slot = { id: created.agent.id, workspaceId: created.workspace.id, projectId: target.projectId, lastKeptAlive: Date.now() };
    } catch (error) {
      lane.retryAt = Date.now() + retryMs;
      lane.recovered = false;
      console.warn('Conversation Hub could not warm a chat:', String(error));
      return null;
    }
  }

  async open(input: { hostId: string; projectId: string; provider: WarmChatProvider }, localHostId: string) {
    // Plugin RPCs go to the host that owns the installation, not an arbitrary target host.
    if (localHostId !== input.hostId) return null;
    const slot = await this.enqueue(input.provider, async lane => {
      const host = await this.connect();
      return host ? this.reconcile(host, input.provider, lane, true, input.projectId) : null;
    });
    return slot ? { workspaceId: slot.workspaceId } : null;
  }

  used(agent: { id: string; workspaceId?: string | null; metadata?: Record<string, unknown> }) {
    const state = warmChatState(agent);
    if (!state || this.stopped) return;
    void this.enqueue(state.provider, async lane => {
      const host = await this.connect();
      if (!host || this.stopped) return;
      await this.clear(host.api, agent);
      if (lane.slot?.id === agent.id) {
        lane.slot = undefined;
        lane.retryAt = 0;
      }
      await this.reconcile(host, state.provider, lane, false);
    }).catch(error => console.warn('Conversation Hub could not retire a warm chat:', String(error)));
  }

  async close() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.unsubscribe?.();
    const host = await this.host?.catch(() => null);
    await host?.api.dispose();
    await this.local.close();
    await Promise.all([...this.lanes.values()].map(lane => lane.queue));
  }
}
