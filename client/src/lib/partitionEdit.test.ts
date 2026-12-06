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
  it("returns empty map when pair has no members", () => {
    expect(groupsToAssignment([], [["m1"]])).toEqual(new Map());
  });

  it("defaults all members to group 0 when groups are null or empty", () => {
    const allZero = new Map([
      ["m1", 0],
      ["m2", 0],
      ["m3", 0],
    ]);
    expect(groupsToAssignment(MEMBERS, null)).toEqual(allZero);
    expect(groupsToAssignment(MEMBERS, undefined)).toEqual(allZero);
    expect(groupsToAssignment(MEMBERS, [])).toEqual(allZero);
  });

  it("preserves multi-group assignments and defaults missing members to 0", () => {
    expect(groupsToAssignment(MEMBERS, [["m1"], ["m2"]])).toEqual(
      new Map([
        ["m1", 0],
        ["m2", 1],
        ["m3", 0],
      ]),
    );
  });

  it("ignores unknown and duplicate member IDs without leaving empty index gaps", () => {
    expect(
      groupsToAssignment(MEMBERS, [["unknown"], ["m2", "m2"], ["m2", "m3"], ["m1"]]),
    ).toEqual(
      new Map([
        ["m2", 0],
        ["m3", 1],
        ["m1", 2],
      ]),
    );
  });

  it("preserves saved groups when member IDs collide with Object.prototype property names", () => {
    const protoMembers = [
      { id: "constructor", text: "Constructor" },
      { id: "toString", text: "ToString" },
      { id: "__proto__", text: "Proto" },
      { id: "valueOf", text: "ValueOf" },
      { id: "hasOwnProperty", text: "HasOwnProperty" },
    ];
    const saved = [
      ["constructor", "valueOf"],
      ["toString", "__proto__"],
      ["hasOwnProperty"],
    ];

    const assign = groupsToAssignment(protoMembers, saved);
    expect(assign.get("constructor")).toBe(0);
    expect(assign.get("valueOf")).toBe(0);
    expect(assign.get("toString")).toBe(1);
    expect(assign.get("__proto__")).toBe(1);
    expect(assign.get("hasOwnProperty")).toBe(2);

    const highest = protoMembers.reduce(
      (max, m) => Math.max(max, assign.get(m.id) ?? 0),
      0,
    );
    expect(highest).toBe(2);

    const roundTripped = assignmentToGroups(protoMembers, assign);
    expect(roundTripped).toEqual(saved);
    expect(
      validatePartitionGroups(
        roundTripped,
        protoMembers.map((m) => m.id),
        8,
      ),
    ).toBeNull();
  });
});

describe("assignmentToGroups", () => {
  it("returns empty groups array when pair has no members", () => {
    expect(assignmentToGroups([], new Map([["m1", 0]]))).toEqual([]);
  });

  it("ignores unknown keys, defaults missing/invalid indices to 0, and compacts by index", () => {
    const groups = assignmentToGroups(
      MEMBERS,
      new Map([
        ["ghost", 1],
        ["m1", 3],
        ["m2", 1],
        // m3 missing -> group 0
      ]),
    );
    expect(groups).toEqual([["m3"], ["m2"], ["m1"]]);
    expect(validatePartitionGroups(groups, MEMBERS.map((m) => m.id), 8)).toBeNull();
  });

  it("falls back negative or non-integer group indices to group 0", () => {
    const groups = assignmentToGroups(
      MEMBERS,
      new Map([
        ["m1", -1],
        ["m2", Number.NaN],
        ["m3", 2],
      ]),
    );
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
