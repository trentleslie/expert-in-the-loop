import type { PairMember } from "@shared/members";

const GROUP_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

/**
 * Format a 0-based concept group index as a compact label (A, B, ..., Z, then 27+).
 */
export function partitionGroupLabel(index: number): string {
  return GROUP_LABELS[index] ?? String(index + 1);
}

/**
 * Convert stored partition groups (`[[id, ...], ...]`) into a per-member group index map.
 *
 * Unknown or duplicate member IDs are ignored, groups with no remaining known members do
 * not consume an index, and any pair member absent from `groups` defaults to group `0`.
 */
export function groupsToAssignment(
  members: readonly Pick<PairMember, "id">[],
  groups: readonly (readonly string[])[] | null | undefined,
): Map<string, number> {
  const assign = new Map<string, number>();
  if (members.length === 0) return assign;

  const validIds = new Set(members.map((m) => m.id));

  if (Array.isArray(groups)) {
    let nextGroup = 0;
    for (const group of groups) {
      if (!Array.isArray(group)) continue;
      let added = false;
      for (const id of group) {
        if (typeof id !== "string" || !validIds.has(id) || assign.has(id)) continue;
        assign.set(id, nextGroup);
        added = true;
      }
      if (added) {
        nextGroup += 1;
      }
    }
  }

  for (const member of members) {
    if (!assign.has(member.id)) {
      assign.set(member.id, 0);
    }
  }

  return assign;
}

/**
 * Convert a per-member group index map back into non-empty `string[][]` partition groups.
 *
 * Unknown keys in `assignment` are dropped, missing or invalid indices default to group `0`,
 * and non-empty groups are compacted in ascending group-index order.
 */
export function assignmentToGroups(
  members: readonly Pick<PairMember, "id">[],
  assignment: ReadonlyMap<string, number>,
): string[][] {
  if (members.length === 0) return [];

  const byGroup = new Map<number, string[]>();
  for (const member of members) {
    const raw = assignment.get(member.id);
    const groupIndex =
      typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : 0;
    const bucket = byGroup.get(groupIndex);
    if (bucket) {
      bucket.push(member.id);
    } else {
      byGroup.set(groupIndex, [member.id]);
    }
  }

  return Array.from(byGroup.keys())
    .sort((a, b) => a - b)
    .map((groupIndex) => byGroup.get(groupIndex)!);
}
