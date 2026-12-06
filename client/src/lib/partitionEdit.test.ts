import { describe, expect, it } from "vitest";
import { validatePartitionGroups } from "@shared/partitionVote";
import {
  assignmentToGroups,
  groupsToAssignment,
  partitionGroupLabel,
} from "./partitionEdit";

const MEMBERS = [
  { id: "m1", text: "Member 1" },
  { id: "m2", text: "Member 2" },
  { id: "m3", text: "Member 3" },
];

describe("partitionGroupLabel", () => {
  it("formats A through Z and falls back to 1-based integers beyond Z", () => {
    expect(partitionGroupLabel(0)).toBe("A");
    expect(partitionGroupLabel(25)).toBe("Z");
    expect(partitionGroupLabel(26)).toBe("27");
  });
});

describe("groupsToAssignment", () => {
  it("returns empty object when pair has no members", () => {
    expect(groupsToAssignment([], [["m1"]])).toEqual({});
  });

  it("defaults all members to group 0 when groups are null or empty", () => {
    expect(groupsToAssignment(MEMBERS, null)).toEqual({ m1: 0, m2: 0, m3: 0 });
    expect(groupsToAssignment(MEMBERS, undefined)).toEqual({ m1: 0, m2: 0, m3: 0 });
    expect(groupsToAssignment(MEMBERS, [])).toEqual({ m1: 0, m2: 0, m3: 0 });
  });

  it("preserves multi-group assignments and defaults missing members to 0", () => {
    expect(groupsToAssignment(MEMBERS, [["m1"], ["m2"]])).toEqual({
      m1: 0,
      m2: 1,
      m3: 0,
    });
  });

  it("ignores unknown and duplicate member IDs without leaving empty index gaps", () => {
    expect(
      groupsToAssignment(MEMBERS, [["unknown"], ["m2", "m2"], ["m2", "m3"], ["m1"]]),
    ).toEqual({
      m2: 0,
      m3: 1,
      m1: 2,
    });
  });
});

describe("assignmentToGroups", () => {
  it("returns empty groups array when pair has no members", () => {
    expect(assignmentToGroups([], { m1: 0 })).toEqual([]);
  });

  it("ignores unknown keys, defaults missing/invalid indices to 0, and compacts by index", () => {
    const groups = assignmentToGroups(MEMBERS, {
      ghost: 1,
      m1: 3,
      m2: 1,
      // m3 missing -> group 0
    });
    expect(groups).toEqual([["m3"], ["m2"], ["m1"]]);
    expect(validatePartitionGroups(groups, MEMBERS.map((m) => m.id), 8)).toBeNull();
  });

  it("falls back negative or non-integer group indices to group 0", () => {
    const groups = assignmentToGroups(MEMBERS, {
      m1: -1,
      m2: Number.NaN,
      m3: 2,
    });
    expect(groups).toEqual([["m1", "m2"], ["m3"]]);
  });

  it("round-trips existing groupings cleanly", () => {
    const original = [["m1", "m3"], ["m2"]];
    const assign = groupsToAssignment(MEMBERS, original);
    const roundTripped = assignmentToGroups(MEMBERS, assign);
    expect(roundTripped).toEqual(original);
    expect(validatePartitionGroups(roundTripped, MEMBERS.map((m) => m.id), 8)).toBeNull();
  });
});
