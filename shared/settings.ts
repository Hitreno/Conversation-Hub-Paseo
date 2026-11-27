import { defineSettings } from '@getpaseo/plugin';
import { z } from 'zod';
export const organization = defineSettings({
  id: 'organization', scope: 'host', version: 1,
  schema: z.object({
    mode: z.enum(['folders', 'dividers']).default('folders'),
    groups: z.array(z.object({ id: z.string(), parentId: z.string().optional(), topLevel: z.boolean().optional(), projectKey: z.string().optional(), name: z.string().trim().min(1).max(60), icon: z.string().min(1).max(80).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), pinned: z.boolean().optional(), workspacePaths:z.array(z.string().min(1).max(4096)).max(64).optional(), agentIds: z.array(z.string()) })).default([]),
    ungroupedOrder: z.array(z.string()).default([]),
    assignments: z.array(z.object({ hostId: z.string(), agentId: z.string(), folderHostId: z.string(), groupId: z.string().nullable(), beforeId: z.string().optional(), beforeHostId: z.string().optional() })).optional(),
  }),
});
export const workspaceRouting=defineSettings({id:'workspace-routing',scope:'host',version:1,schema:z.object({enabled:z.boolean().default(true),includeSubdirectories:z.boolean().default(true),includeWorktrees:z.boolean().default(true),includeSubagents:z.boolean().default(false)})});

// Additional hosts are namespaced inside this installation; legacy groups stay untouched.
export const hostOrganizations = defineSettings({
  id: 'host-organizations', scope: 'host', version: 1,
  schema: z.object({ hosts: z.record(z.string(), organization.schema).default({}) }),
});

export const displayPreferences = defineSettings({
  id: 'display-preferences', scope: 'host', version: 1,
  schema: z.object({
    grouping: z.enum(['manual', 'server', 'project', 'server-project']).default('manual'),
    showServer: z.boolean().default(false),
    showTabs: z.boolean().default(true),
    tabStyle: z.enum(['full', 'compact', 'number']).default('full'),
    showCounts: z.boolean().default(true),
    multilineTitles: z.boolean().default(false),
    sortBy: z.enum(['activity', 'created', 'title', 'manual']).default('activity'),
    sortDirection: z.enum(['asc', 'desc']).default('desc'),
    showRecent: z.boolean().default(true),
    recentLimit: z.number().int().min(1).max(30).default(10),
    folderSortBy: z.enum(['manual', 'title', 'activity']).default('manual'),
    folderSortDirection: z.enum(['asc', 'desc']).default('asc'),
    loadingColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#4F86F7'),
    loadingEffect: z.enum(['spinner', 'orbit', 'pulse', 'dots', 'bars']).default('spinner'),
    showBackground: z.boolean().default(true),
    filter: z.enum(['all', 'running', 'attention', 'errors']).default('all'),
  }),
});

export const projectAppearance = defineSettings({
  id: 'project-appearance', scope: 'host', version: 1,
  schema: z.object({ projects: z.record(z.string(), z.object({
    name: z.string().trim().max(60),
    icon: z.string().min(1).max(80),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    image: z.string().max(180000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/).optional(),
  })).default({}) }),
});


// Per-device view state: what is folded or open on a phone should not fold the desktop. Shared structure stays in host documents.
export const viewState = defineSettings({
  id: 'view-state', scope: 'device', version: 1,
  schema: z.object({
    open: z.record(z.string(), z.boolean()).default({}),
    showAll: z.array(z.string()).default([]),
    activeTab: z.string().nullable().default(null),
    providerTab: z.enum(['pi-chat', 'pi']).optional(),
    titleLines: z.number().int().min(1).max(2).nullable().default(null),
  }),
});

// Conversations pinned to the top, newest pin first. Paseo's own pin is per workspace, and one workspace can hold dozens of conversations.
export const pinnedConversations = defineSettings({
  id: 'pinned-conversations', scope: 'host', version: 1,
  schema: z.object({ items: z.array(z.object({ hostId: z.string(), agentId: z.string() })).default([]) }),
});

const newChatWorkspace = z.object({ hostId: z.string().min(1), workspaceId: z.string().min(1) }).nullable().default(null);

const newChatProject = z.object({ hostId: z.string().min(1), projectId: z.string().min(1) }).nullable().optional();

export const providerSidebarSettings = defineSettings({
  id: 'provider-sidebar', scope: 'host', version: 1,
  schema: z.object({
    chatProject: newChatProject,
    workProject: newChatProject,
    // Legacy targets are read only when no explicit project choice has been saved.
    chatWorkspace: newChatWorkspace,
    workWorkspace: newChatWorkspace,
    projectPlusAction: z.enum(['new-workspace', 'new-tab']).default('new-workspace'),
    archivedProjectKeys: z.array(z.string().min(1)).default([]),
  }),
});

export const sidebarTabs = defineSettings({
  id: 'sidebar-tabs', scope: 'host', version: 1,
  schema: z.object({
    enabled: z.boolean().default(true), activeId: z.string().default('all'),
    tabs: z.array(z.object({
      id: z.string().min(1), name: z.string().trim().min(1).max(40), open: z.boolean().default(true),
      organization: organization.schema,
      hosts: z.record(z.string(), organization.schema).default({}),
      members: z.array(z.object({hostId:z.string(),agentId:z.string()})).default([]),
    })).default([]),
  }),
});
