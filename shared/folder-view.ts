import { groupAncestors, groupsByParent, type Group } from './model';
export type FolderPatch = Partial<Pick<Group, 'name' | 'icon' | 'color' | 'pinned' | 'workspacePaths'>>;
export interface FolderEntry { group: Group; depth: number; pinnedSection: boolean; renderKey: string }
export function matchesFolder(group: Pick<Group, 'name'>, search: string): boolean {
  const query = search.trim().toLocaleLowerCase();
  return !query || group.name.toLocaleLowerCase().includes(query);
}
/** A pinned folder is a shortcut; its canonical row and parent membership stay in place. */
export function favoriteFolderRoots(groups: readonly Group[]): Group[] {
  const byId = new Map(groups.map(group => [group.id, group]));
  return groups.filter(group => group.pinned && !groupAncestors(byId, group.parentId).some(parent => parent.pinned));
}
export function folderEntries(groups: readonly Group[], isOpen: (id: string) => boolean, showPinned = true, search = ''): FolderEntry[] {
  const result: FolderEntry[] = [];
  const visible = groups.filter(group => matchesFolder(group, search));
  const visibleIds = new Set(visible.map(group => group.id));
  const children = groupsByParent(visible);
  const append = (roots: readonly Group[], pinnedSection: boolean) => {
    const visited = new Set<string>();
    const pending = roots.map(group => ({ group, depth: 0 })).reverse();
    while (pending.length) {
      const { group, depth } = pending.pop()!;
      if (visited.has(group.id)) continue;
      visited.add(group.id);
      result.push({ group, depth, pinnedSection, renderKey: JSON.stringify([pinnedSection ? 'favorite' : 'regular', group.id]) });
      // Project rows render their own children.
      if (group.projectKey || !isOpen(group.id)) continue;
      const siblings = children.get(group.id) ?? [];
      for (let index = siblings.length - 1; index >= 0; index--) {
        pending.push({ group: siblings[index], depth: depth + 1 });
      }
    }
  };
  if (showPinned) append(favoriteFolderRoots(visible), true);
  const roots = children.get(undefined) ?? [];
  const detached = visible.filter(group => group.parentId && !visibleIds.has(group.parentId));
  append([...roots, ...detached], false);
  return result;
}
export function pinnedFirst<T extends { pinned?: boolean }>(groups: readonly T[]): T[] {
  return [...groups.filter(group => group.pinned), ...groups.filter(group => !group.pinned)];
}
/** Optional settings keys must be absent, never undefined: Paseo validates z.json() before sending. */
export function applyFolderPatch(group:Group,patch:FolderPatch):Group {
  const next={...group,...patch};
  if(next.icon===undefined)delete next.icon;
  if(next.color===undefined)delete next.color;
  if(next.workspacePaths===undefined)delete next.workspacePaths;
  return next;
}
