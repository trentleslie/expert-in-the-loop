import { describe, expect, it } from "vitest";
import {
  detectBiomapperFormat,
  isSelfPair,
  normalizeBiomapperPayload,
  pairDedupKey,
} from "./biomapperIngest";
import { parseMembers } from "./members";

describe("biomapperIngest", () => {
  it("normalizes biomapper_entity batches including chosen_kg_id, candidates, certificate, and unmapped items", () => {
    const batch = {
      results: [
        {
          name: "Ceramide (d18:1/16:0)",
          dataset: "metabolon_demo",
          curies: ["PUBCHEM.COMPOUND:5283564"],
          chosen_kg_id: "CHEBI:17761",
          kg_ids: ["CHEBI:17761", "CHEBI:52639"],
          kestrel_results: [
            { id: "CHEBI:17761", name: "Ceramide d18:1/16:0", score: 0.94, category: "CHEBI" },
            { id: "CHEBI:52639", name: "Glucosylceramide", score: 0.41, category: "CHEBI" },
          ],
          chosen_kg_id_lipid_hint: "Exact acyl chain match",
          name_is_mixture: false,
          resolution_certificate: {
            state: "resolved",
            structure_status: "verified",
            independent_source: "RefMet",
          },
        },
        {
          name: "Synthetic Peptide Blend X",
          source_id: "pep_mix_001",
          dataset: "metabolon_demo",
          chosen_kg_id: null,
          name_is_mixture: true,
          kestrel_results: [
            { id: "UNII:ABC123", name: "Peptide Component A", score: 0.35, category: "UNII" },
          ],
          resolution_certificate: {
            state: "refused",
            refusal_reason: "Mixture cannot map to a single graph node",
          },
        },
      ],
    };

    expect(detectBiomapperFormat(batch)).toBe("biomapper_entity");
    const res = normalizeBiomapperPayload(batch, {
      campaignId: "camp-1",
      defaultPairType: "biomapper_entity",
    });

    expect(res.format).toBe("biomapper_entity");
    expect(res.invalidIndices).toEqual([]);
    expect(res.pairs).toHaveLength(2);

    const [resolved, unmapped] = res.pairs;
    expect(resolved.itemShape).toBe("single_entity");
    expect(resolved.targetId).toBe("CHEBI:17761");
    expect(resolved.targetText).toBe("Ceramide d18:1/16:0");
    expect(resolved.candidates?.map((c) => c.id)).toEqual(["CHEBI:17761", "CHEBI:52639"]);
    expect(resolved.candidates?.find((c) => c.id === "CHEBI:17761")?.isChosen).toBe(true);
    expect(resolved.resolutionCertificate).toMatchObject({ state: "resolved" });

    expect(unmapped.itemShape).toBe("unmapped");
    expect(unmapped.targetId).toBeNull();
    expect(unmapped.targetText).toBeNull();
    expect(unmapped.llmReasoning).toBe("Mixture cannot map to a single graph node");
    expect(isSelfPair(unmapped, ["pep_"])).toBe(false);
  });

  it("normalizes biomapper_ui eitl_pairs format", () => {
    const payload = {
      eitl_pairs: [
        {
          source_text: "Fasting Plasma Glucose",
          source_id: "cohort_a_glu",
          source_dataset: "CohortA",
          target_text: "Glucose [Moles/volume] in Plasma",
          target_id: "LOINC:14749-6",
          target_dataset: "LOINC",
          pair_type: "biomarker_harmonization",
          resolution_layer: "ai_assisted",
          llm_confidence: 0.91,
        },
      ],
    };

    const res = normalizeBiomapperPayload(payload, {
      campaignId: "camp-2",
      defaultPairType: "custom",
    });
    expect(res.format).toBe("biomapper_ui_eitl");
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0].resolutionLayer).toBe("ai_assisted");
    expect(res.pairs[0].targetId).toBe("LOINC:14749-6");
    expect(res.pairs[0].itemShape).toBe("pair");
  });

  it("normalizes 2-cohort harmonize_cohorts links and 1-sided unresolved items", () => {
    const payload = {
      links: [
        {
          members: [
            { cohort: "cohort_alpha", key: "var_hba1c", name: "Glycated Hemoglobin" },
            { cohort: "cohort_beta", key: "lab_a1c", name: "Hemoglobin A1c %" },
          ],
          arm: "direct",
          basis: "unit_and_name_match",
        },
      ],
      unresolved: [
        {
          members: [{ cohort: "cohort_alpha", key: "var_orphan", name: "Custom Assay Z" }],
          arm: "unmatched",
          basis: "no_candidate",
        },
      ],
    };

    const res = normalizeBiomapperPayload(payload, {
      campaignId: "camp-3",
      defaultPairType: "cohort_link",
    });
    expect(res.format).toBe("harmonize_cohorts");
    expect(res.pairs).toHaveLength(2);
    expect(res.pairs[0].itemShape).toBe("pair");
    expect(res.pairs[0].targetId).toBe("lab_a1c");
    expect(res.pairs[1].itemShape).toBe("unmapped");
    expect(res.pairs[1].targetId).toBeNull();
  });

  it("normalizes N-cohort harmonize_many groups into parseMembers()-compatible sourceMetadata.members", () => {
    const payload = {
      groups: [
        {
          group_id: "grp_lipids_01",
          concept_label: "HDL Cholesterol Group",
          members: [
            { cohort: "cohort_a", key: "hdl_1", name: "HDL-C mg/dL" },
            { cohort: "cohort_b", key: "hdl_2", name: "High-Density Lipoprotein Cholesterol" },
            { cohort: "cohort_c", key: "ldl_bad", name: "LDL Cholesterol" },
          ],
          basis: "embedding_cluster",
        },
      ],
    };

    const res = normalizeBiomapperPayload(payload, {
      campaignId: "camp-4",
      defaultPairType: "n_cohort_partition",
    });
    expect(res.format).toBe("harmonize_many");
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0].itemShape).toBe("cohort_group");
    expect(res.pairs[0].targetId).toBeNull();

    const parsedMembers = parseMembers(res.pairs[0].sourceMetadata);
    expect(parsedMembers).toHaveLength(3);
    expect(parsedMembers.map((m) => m.id)).toEqual([
      "cohort_a:hdl_1",
      "cohort_b:hdl_2",
      "cohort_c:ldl_bad",
    ]);
  });

  it("computes shape-aware dedup keys distinguishing datasets and one-sided items", () => {
    expect(
      pairDedupKey({
        sourceDataset: "A",
        sourceId: "s1",
        targetDataset: "B",
        targetId: "t1",
      }),
    ).toBe("A::s1::B::t1");
    expect(
      pairDedupKey({
        sourceDataset: "A",
        sourceId: "s1",
        targetDataset: null,
        targetId: null,
        itemShape: "unmapped",
      }),
    ).toBe("unmapped::A::s1");
  });

  it("normalizes real harmonize_cohorts and harmonize_many report envelopes with kind and arms", () => {
    const cohortsReport = {
      schema_version: "1.0",
      kind: "harmonize_cohorts",
      entity: "metabolite",
      labels: { a: "cohort_alpha", b: "cohort_beta" },
      arms: {
        names_only: {
          links: [
            {
              a_key: "A_ONLY_1",
              b_key: "B_ONLY_1",
              a_name: "Betaine",
              b_name: "Trimethylglycine",
              basis: "name_exact",
            },
          ],
          unresolved_rows: {},
        },
        identifier: {
          links: [
            {
              a_key: "A_1",
              b_key: "B_1",
              a_name: "Synthetic Carnitine",
              b_name: "D-Carnitine",
              a_chosen_kg_id: "CHEBI:SYN1",
              b_chosen_kg_id: "CHEBI:SYN1",
              basis: "shared_curie",
              bases: ["shared_curie"],
              shared_identifiers: ["CHEBI:SYN1"],
              one_to_one: true,
            },
          ],
          unresolved_rows: {
            cohort_alpha: [{ key: "A_UNRES", name: "Unknown Peak 404" }],
            cohort_beta: [],
          },
        },
      },
    };

    const resCohorts = normalizeBiomapperPayload(cohortsReport, {
      campaignId: "camp-real-cohorts",
      defaultPairType: "custom",
    });
    expect(resCohorts.format).toBe("harmonize_cohorts");
    expect(resCohorts.invalidIndices).toEqual([]);
    expect(resCohorts.pairs).toHaveLength(2);
    expect(resCohorts.pairs[0].sourceDataset).toBe("cohort_alpha");
    expect(resCohorts.pairs[0].targetDataset).toBe("cohort_beta");
    expect(resCohorts.pairs[0].sourceId).toBe("A_1");
    expect(resCohorts.pairs[0].targetId).toBe("B_1");
    expect(resCohorts.pairs[0].itemShape).toBe("pair");
    expect(resCohorts.pairs[1].sourceId).toBe("A_UNRES");
    expect(resCohorts.pairs[1].targetId).toBeNull();
    expect(resCohorts.pairs[1].itemShape).toBe("unmapped");

    const resNamesOnly = normalizeBiomapperPayload(cohortsReport, {
      campaignId: "camp-real-cohorts",
      defaultPairType: "custom",
      arm: "names_only",
    });
    expect(resNamesOnly.pairs).toHaveLength(1);
    expect(resNamesOnly.pairs[0].sourceId).toBe("A_ONLY_1");

    const manyReport = {
      schema_version: "1.0",
      kind: "harmonize_many",
      entity: "metabolite",
      labels: ["alpha", "beta", "gamma"],
      arms: {
        identifier: {
          arm: "identifier",
          groups: [
            {
              node: "CHEBI:SYN_GRP_1",
              cohorts: ["alpha", "beta", "gamma"],
              n_cohorts: 3,
              clean: false,
              multiplicity: true,
              broad: false,
              members: [
                { cohort: "alpha", key: "K1", name: "Metabolite X1", broad: false },
                { cohort: "beta", key: "K2", name: "Metabolite X2", broad: false },
                { cohort: "gamma", key: "K3", name: "Metabolite X3", broad: false },
              ],
            },
          ],
        },
      },
    };

    const resMany = normalizeBiomapperPayload(manyReport, {
      campaignId: "camp-real-many",
      defaultPairType: "custom",
    });
    expect(resMany.format).toBe("harmonize_many");
    expect(resMany.pairs).toHaveLength(1);
    expect(resMany.pairs[0].sourceId).toBe("CHEBI:SYN_GRP_1");
    expect(resMany.pairs[0].itemShape).toBe("cohort_group");
    expect(parseMembers(resMany.pairs[0].sourceMetadata)).toHaveLength(3);
  });
});
