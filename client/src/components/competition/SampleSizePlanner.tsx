import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import { formatApiError, readJsonOrThrow } from "@/lib/competitionHelpers";
import { Calculator, Loader2, CheckCircle2 } from "lucide-react";
import type { SampleSizeRequest, SampleSizeResponse } from "@shared/statsTypes";

export type StudyPlanValues = {
  targetRaters: number;
  expectedAgreement: number;
  expectedPrevalence: number;
  desiredCiWidth: number;
};

const DEFAULT_STUDY_PLAN: StudyPlanValues = {
  targetRaters: 3,
  expectedAgreement: 0.8,
  expectedPrevalence: 0.5,
  desiredCiWidth: 0.2,
};

function clampRaters(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_STUDY_PLAN.targetRaters;
  return Math.min(50, Math.max(2, Math.round(value)));
}

function clampFloat(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function planValuesKey(values: StudyPlanValues): string {
  return `${values.targetRaters}|${values.expectedAgreement}|${values.expectedPrevalence}|${values.desiredCiWidth}`;
}

export function SampleSizePlanner({
  initialValues,
  onPlanChange,
  onDraftChange,
  compact = false,
  autoCompute = true,
  observedItems,
  observedRaters,
}: {
  initialValues?: Partial<StudyPlanValues>;
  onPlanChange?: (values: StudyPlanValues, result: SampleSizeResponse | null) => void;
  onDraftChange?: (values: StudyPlanValues) => void;
  compact?: boolean;
  autoCompute?: boolean;
  observedItems?: number;
  observedRaters?: number;
}) {
  const initRaters = clampRaters(
    initialValues?.targetRaters ?? DEFAULT_STUDY_PLAN.targetRaters,
  );
  const initAgreement = clampFloat(
    initialValues?.expectedAgreement ?? DEFAULT_STUDY_PLAN.expectedAgreement,
    0.05,
    0.99,
    DEFAULT_STUDY_PLAN.expectedAgreement,
  );
  const initPrevalence = clampFloat(
    initialValues?.expectedPrevalence ?? DEFAULT_STUDY_PLAN.expectedPrevalence,
    0.05,
    0.95,
    DEFAULT_STUDY_PLAN.expectedPrevalence,
  );
  const initCiWidth = clampFloat(
    initialValues?.desiredCiWidth ?? DEFAULT_STUDY_PLAN.desiredCiWidth,
    0.02,
    0.8,
    DEFAULT_STUDY_PLAN.desiredCiWidth,
  );

  const [targetRaters, setTargetRaters] = useState<number>(initRaters);
  const [expectedAgreement, setExpectedAgreement] = useState<number>(initAgreement);
  const [expectedPrevalence, setExpectedPrevalence] = useState<number>(initPrevalence);
  const [desiredCiWidth, setDesiredCiWidth] = useState<number>(initCiWidth);

  const [ratersDraft, setRatersDraft] = useState<string>(String(initRaters));
  const [agreementDraft, setAgreementDraft] = useState<string>(String(initAgreement));
  const [prevalenceDraft, setPrevalenceDraft] = useState<string>(String(initPrevalence));
  const [ciWidthDraft, setCiWidthDraft] = useState<string>(String(initCiWidth));

  const [result, setResult] = useState<SampleSizeResponse | null>(null);
  const [computedForKey, setComputedForKey] = useState<string | null>(null);
  const [activeRequestSeq, setActiveRequestSeq] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const activeRequestKeyRef = useRef<string | null>(null);

  const invalidatePendingCalculation = () => {
    requestSeqRef.current += 1;
    activeRequestKeyRef.current = null;
    setActiveRequestSeq(null);
    setResult(null);
    setComputedForKey(null);
    setErrorMsg(null);
  };

  const computeMutation = useMutation({
    mutationFn: async ({
      payload,
      seq,
    }: {
      payload: SampleSizeRequest;
      seq: number;
    }) => {
      const res = await apiRequest("POST", "/api/stats/sample-size", payload);
      const data = await readJsonOrThrow<SampleSizeResponse>(res);
      return { data, seq, payload };
    },
    onSuccess: ({ data, seq, payload }) => {
      if (seq !== requestSeqRef.current) return;
      activeRequestKeyRef.current = null;
      setActiveRequestSeq(null);
      setResult(data);
      setComputedForKey(planValuesKey(payload));
      setErrorMsg(null);
      onPlanChange?.(payload, data);
    },
    onError: (err: unknown, vars) => {
      if (vars.seq !== requestSeqRef.current) return;
      activeRequestKeyRef.current = null;
      setActiveRequestSeq(null);
      setErrorMsg(formatApiError(err, "Unable to compute sample size."));
    },
  });

  const buildCurrentValues = (overrides?: Partial<StudyPlanValues>): StudyPlanValues => {
    const parsedRaters =
      overrides?.targetRaters ??
      (ratersDraft.trim() !== "" ? clampRaters(Number(ratersDraft)) : targetRaters);
    const parsedAgreement =
      overrides?.expectedAgreement ??
      (agreementDraft.trim() !== ""
        ? clampFloat(Number(agreementDraft), 0.05, 0.99, expectedAgreement)
        : expectedAgreement);
    const parsedPrevalence =
      overrides?.expectedPrevalence ??
      (prevalenceDraft.trim() !== ""
        ? clampFloat(Number(prevalenceDraft), 0.05, 0.95, expectedPrevalence)
        : expectedPrevalence);
    const parsedCiWidth =
      overrides?.desiredCiWidth ??
      (ciWidthDraft.trim() !== ""
        ? clampFloat(Number(ciWidthDraft), 0.02, 0.8, desiredCiWidth)
        : desiredCiWidth);

    return {
      targetRaters: parsedRaters,
      expectedAgreement: parsedAgreement,
      expectedPrevalence: parsedPrevalence,
      desiredCiWidth: parsedCiWidth,
    };
  };

  const runCalculation = (overrides?: Partial<StudyPlanValues>) => {
    const payload = buildCurrentValues(overrides);
    setTargetRaters(payload.targetRaters);
    setExpectedAgreement(payload.expectedAgreement);
    setExpectedPrevalence(payload.expectedPrevalence);
    setDesiredCiWidth(payload.desiredCiWidth);
    setRatersDraft(String(payload.targetRaters));
    setAgreementDraft(String(payload.expectedAgreement));
    setPrevalenceDraft(String(payload.expectedPrevalence));
    setCiWidthDraft(String(payload.desiredCiWidth));
    onDraftChange?.(payload);

    const seq = ++requestSeqRef.current;
    activeRequestKeyRef.current = planValuesKey(payload);
    setActiveRequestSeq(seq);
    setErrorMsg(null);
    computeMutation.mutate({ payload, seq });
  };

  const initKey = `${initRaters}|${initAgreement}|${initPrevalence}|${initCiWidth}`;
  useEffect(() => {
    setTargetRaters(initRaters);
    setExpectedAgreement(initAgreement);
    setExpectedPrevalence(initPrevalence);
    setDesiredCiWidth(initCiWidth);
    setRatersDraft(String(initRaters));
    setAgreementDraft(String(initAgreement));
    setPrevalenceDraft(String(initPrevalence));
    setCiWidthDraft(String(initCiWidth));
    if (autoCompute) {
      const payload: StudyPlanValues = {
        targetRaters: initRaters,
        expectedAgreement: initAgreement,
        expectedPrevalence: initPrevalence,
        desiredCiWidth: initCiWidth,
      };
      onDraftChange?.(payload);
      const seq = ++requestSeqRef.current;
      activeRequestKeyRef.current = planValuesKey(payload);
      setActiveRequestSeq(seq);
      setErrorMsg(null);
      computeMutation.mutate({ payload, seq });
    } else {
      invalidatePendingCalculation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initKey]);

  const isCalculating = activeRequestSeq !== null;
  const resultMatchesCurrent = (() => {
    if (!result || !computedForKey) return false;
    if (
      ratersDraft.trim() === "" ||
      agreementDraft.trim() === "" ||
      prevalenceDraft.trim() === "" ||
      ciWidthDraft.trim() === ""
    ) {
      return false;
    }
    const r = Number(ratersDraft);
    const a = Number(agreementDraft);
    const p = Number(prevalenceDraft);
    const c = Number(ciWidthDraft);
    if (
      !Number.isFinite(r) ||
      !Number.isFinite(a) ||
      !Number.isFinite(p) ||
      !Number.isFinite(c) ||
      r < 2 ||
      r > 50 ||
      Math.round(r) !== r ||
      a < 0.05 ||
      a > 0.99 ||
      p < 0.05 ||
      p > 0.95 ||
      c < 0.02 ||
      c > 0.8
    ) {
      return false;
    }
    return computedForKey === planValuesKey({
      targetRaters: r,
      expectedAgreement: a,
      expectedPrevalence: p,
      desiredCiWidth: c,
    });
  })();
  const displayedResult = resultMatchesCurrent ? result : null;

  const targetMet =
    displayedResult != null &&
    observedItems != null &&
    observedRaters != null &&
    observedItems >= displayedResult.requiredItems &&
    observedRaters >= targetRaters;

  return (
    <Card className="border-border bg-white" data-testid="card-sample-size-planner">
      <CardHeader className={compact ? "pb-3" : "pb-4"}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#113682]" />
            <CardTitle className="text-base font-semibold text-[#0B152D]">
              Rotondi-Donner Sample-Size Planner
            </CardTitle>
          </div>
          <Badge variant="outline" className="font-mono text-xs text-[#113682] border-[#113682]/30 bg-[#F4F6FA]">
            CI-Width Target
          </Badge>
        </div>
        <CardDescription className="text-xs text-muted-foreground">
          Calculate the minimum number of items and total reviews needed to bound inter-rater agreement within your target 95% confidence interval width.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1">
            <Label htmlFor="ss-raters" className="text-xs font-medium text-[#0B152D]">
              Target Raters
            </Label>
            <Input
              id="ss-raters"
              type="number"
              min={2}
              max={50}
              step={1}
              value={ratersDraft}
              onChange={(e) => {
                invalidatePendingCalculation();
                const raw = e.target.value;
                setRatersDraft(raw);
                if (raw.trim() !== "") {
                  const parsed = Number(raw);
                  if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 50) {
                    const next = Math.round(parsed);
                    setTargetRaters(next);
                    onDraftChange?.({
                      targetRaters: next,
                      expectedAgreement,
                      expectedPrevalence,
                      desiredCiWidth,
                    });
                  }
                }
              }}
              onBlur={() => {
                const next =
                  ratersDraft.trim() === ""
                    ? targetRaters
                    : clampRaters(Number(ratersDraft));
                const nextPlan: StudyPlanValues = {
                  targetRaters: next,
                  expectedAgreement,
                  expectedPrevalence,
                  desiredCiWidth,
                };
                const nextKey = planValuesKey(nextPlan);
                const valueChanged = next !== targetRaters;
                if (
                  (activeRequestSeq !== null && activeRequestKeyRef.current !== nextKey) ||
                  (computedForKey !== null && computedForKey !== nextKey)
                ) {
                  invalidatePendingCalculation();
                }
                setTargetRaters(next);
                setRatersDraft(String(next));
                if (valueChanged) {
                  onDraftChange?.(nextPlan);
                }
              }}
              className="font-mono tabular-nums"
              data-testid="input-ss-raters"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-agreement" className="text-xs font-medium text-[#0B152D]">
              Expected Agreement
            </Label>
            <Input
              id="ss-agreement"
              type="number"
              min={0.05}
              max={0.99}
              step={0.05}
              value={agreementDraft}
              onChange={(e) => {
                invalidatePendingCalculation();
                const raw = e.target.value;
                setAgreementDraft(raw);
                if (raw.trim() !== "") {
                  const parsed = Number(raw);
                  if (Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 0.99) {
                    setExpectedAgreement(parsed);
                    onDraftChange?.({
                      targetRaters,
                      expectedAgreement: parsed,
                      expectedPrevalence,
                      desiredCiWidth,
                    });
                  }
                }
              }}
              onBlur={() => {
                const next =
                  agreementDraft.trim() === ""
                    ? expectedAgreement
                    : clampFloat(Number(agreementDraft), 0.05, 0.99, expectedAgreement);
                const nextPlan: StudyPlanValues = {
                  targetRaters,
                  expectedAgreement: next,
                  expectedPrevalence,
                  desiredCiWidth,
                };
                const nextKey = planValuesKey(nextPlan);
                const valueChanged = next !== expectedAgreement;
                if (
                  (activeRequestSeq !== null && activeRequestKeyRef.current !== nextKey) ||
                  (computedForKey !== null && computedForKey !== nextKey)
                ) {
                  invalidatePendingCalculation();
                }
                setExpectedAgreement(next);
                setAgreementDraft(String(next));
                if (valueChanged) {
                  onDraftChange?.(nextPlan);
                }
              }}
              className="font-mono tabular-nums"
              data-testid="input-ss-agreement"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-prevalence" className="text-xs font-medium text-[#0B152D]">
              Expected Prevalence
            </Label>
            <Input
              id="ss-prevalence"
              type="number"
              min={0.05}
              max={0.95}
              step={0.05}
              value={prevalenceDraft}
              onChange={(e) => {
                invalidatePendingCalculation();
                const raw = e.target.value;
                setPrevalenceDraft(raw);
                if (raw.trim() !== "") {
                  const parsed = Number(raw);
                  if (Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 0.95) {
                    setExpectedPrevalence(parsed);
                    onDraftChange?.({
                      targetRaters,
                      expectedAgreement,
                      expectedPrevalence: parsed,
                      desiredCiWidth,
                    });
                  }
                }
              }}
              onBlur={() => {
                const next =
                  prevalenceDraft.trim() === ""
                    ? expectedPrevalence
                    : clampFloat(Number(prevalenceDraft), 0.05, 0.95, expectedPrevalence);
                const nextPlan: StudyPlanValues = {
                  targetRaters,
                  expectedAgreement,
                  expectedPrevalence: next,
                  desiredCiWidth,
                };
                const nextKey = planValuesKey(nextPlan);
                const valueChanged = next !== expectedPrevalence;
                if (
                  (activeRequestSeq !== null && activeRequestKeyRef.current !== nextKey) ||
                  (computedForKey !== null && computedForKey !== nextKey)
                ) {
                  invalidatePendingCalculation();
                }
                setExpectedPrevalence(next);
                setPrevalenceDraft(String(next));
                if (valueChanged) {
                  onDraftChange?.(nextPlan);
                }
              }}
              className="font-mono tabular-nums"
              data-testid="input-ss-prevalence"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-ci-width" className="text-xs font-medium text-[#0B152D]">
              Desired 95% CI Width
            </Label>
            <Input
              id="ss-ci-width"
              type="number"
              min={0.02}
              max={0.8}
              step={0.02}
              value={ciWidthDraft}
              onChange={(e) => {
                invalidatePendingCalculation();
                const raw = e.target.value;
                setCiWidthDraft(raw);
                if (raw.trim() !== "") {
                  const parsed = Number(raw);
                  if (Number.isFinite(parsed) && parsed >= 0.02 && parsed <= 0.8) {
                    setDesiredCiWidth(parsed);
                    onDraftChange?.({
                      targetRaters,
                      expectedAgreement,
                      expectedPrevalence,
                      desiredCiWidth: parsed,
                    });
                  }
                }
              }}
              onBlur={() => {
                const next =
                  ciWidthDraft.trim() === ""
                    ? desiredCiWidth
                    : clampFloat(Number(ciWidthDraft), 0.02, 0.8, desiredCiWidth);
                const nextPlan: StudyPlanValues = {
                  targetRaters,
                  expectedAgreement,
                  expectedPrevalence,
                  desiredCiWidth: next,
                };
                const nextKey = planValuesKey(nextPlan);
                const valueChanged = next !== desiredCiWidth;
                if (
                  (activeRequestSeq !== null && activeRequestKeyRef.current !== nextKey) ||
                  (computedForKey !== null && computedForKey !== nextKey)
                ) {
                  invalidatePendingCalculation();
                }
                setDesiredCiWidth(next);
                setCiWidthDraft(String(next));
                if (valueChanged) {
                  onDraftChange?.(nextPlan);
                }
              }}
              className="font-mono tabular-nums"
              data-testid="input-ss-ci-width"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-[#FAFBFD] p-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wide">
                Required Items
              </p>
              <p
                className="text-2xl font-semibold font-mono tabular-nums text-[#113682]"
                data-testid="text-ss-required-items"
              >
                {displayedResult ? displayedResult.requiredItems : "-"}
              </p>
            </div>
            <div className="h-8 w-px bg-border hidden sm:block" />
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wide">
                Total Reviews Needed
              </p>
              <p
                className="text-2xl font-semibold font-mono tabular-nums text-[#0B152D]"
                data-testid="text-ss-total-reviews"
              >
                {displayedResult ? displayedResult.totalReviews : "-"}
              </p>
            </div>
            {observedItems != null && observedRaters != null && (
              <>
                <div className="h-8 w-px bg-border hidden sm:block" />
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">
                    Observed Progress
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-sm font-mono tabular-nums text-[#0B152D]">
                      {observedItems} items, {observedRaters} raters
                    </span>
                    {targetMet && (
                      <Badge className="bg-[#005B33]/10 text-[#005B33] border-[#005B33]/30 gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Target Met
                      </Badge>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => runCalculation()}
            disabled={isCalculating}
            className="gap-2 border-[#113682]/30 text-[#113682] hover:bg-[#113682]/5"
            data-testid="button-compute-sample-size"
          >
            {isCalculating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Calculator className="w-4 h-4" />
            )}
            Recalculate
          </Button>
        </div>

        {displayedResult?.notes ? (
          <p className="text-xs text-muted-foreground">{displayedResult.notes}</p>
        ) : (
          displayedResult === null &&
          !isCalculating &&
          !errorMsg && (
            <p className="text-xs text-muted-foreground" data-testid="text-ss-stale">
              Inputs changed - click Recalculate to update
            </p>
          )
        )}
        {errorMsg && (
          <p className="text-xs text-[#E21C52]" data-testid="text-ss-error">
            {errorMsg}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
