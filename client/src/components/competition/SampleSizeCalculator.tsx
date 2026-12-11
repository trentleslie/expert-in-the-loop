import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Calculator, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import type { SampleSizeRequest, SampleSizeResponse } from "@shared/statsTypes";

type StudyPlanValues = {
  targetRaters?: number;
  expectedAgreement?: number;
  expectedPrevalence?: number;
  desiredCiWidth?: number;
};

export function SampleSizeCalculator({
  initialValues,
  onApplyToStudyPlan,
  compact = false,
}: {
  initialValues?: StudyPlanValues | null;
  onApplyToStudyPlan?: (plan: SampleSizeRequest) => void;
  compact?: boolean;
}) {
  const [targetRaters, setTargetRaters] = useState<number>(initialValues?.targetRaters ?? 3);
  const [expectedAgreement, setExpectedAgreement] = useState<number>(
    initialValues?.expectedAgreement ?? 0.8,
  );
  const [expectedPrevalence, setExpectedPrevalence] = useState<number>(
    initialValues?.expectedPrevalence ?? 0.5,
  );
  const [desiredCiWidth, setDesiredCiWidth] = useState<number>(
    initialValues?.desiredCiWidth ?? 0.15,
  );

  const [result, setResult] = useState<SampleSizeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (
        !Number.isFinite(targetRaters) ||
        targetRaters < 2 ||
        !Number.isFinite(expectedAgreement) ||
        expectedAgreement <= 0 ||
        expectedAgreement >= 1 ||
        !Number.isFinite(expectedPrevalence) ||
        expectedPrevalence <= 0 ||
        expectedPrevalence >= 1 ||
        !Number.isFinite(desiredCiWidth) ||
        desiredCiWidth <= 0 ||
        desiredCiWidth >= 1
      ) {
        setError("Enter valid ranges: raters >= 2, agreement/prevalence/CI width between 0.02 and 0.98.");
        setResult(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest("POST", "/api/stats/sample-size", {
          targetRaters,
          expectedAgreement,
          expectedPrevalence,
          desiredCiWidth,
        });
        const data = (await res.json()) as SampleSizeResponse;
        if (!cancelled) {
          setResult(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to compute sample size.");
          setResult(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [targetRaters, expectedAgreement, expectedPrevalence, desiredCiWidth]);

  const handleApply = () => {
    if (!onApplyToStudyPlan) return;
    onApplyToStudyPlan({
      targetRaters,
      expectedAgreement,
      expectedPrevalence,
      desiredCiWidth,
    });
    setApplied(true);
    setTimeout(() => setApplied(false), 2000);
  };

  return (
    <Card className="border-card-border bg-card" data-testid="card-sample-size-calculator">
      <CardHeader className={compact ? "p-3 pb-2" : "pb-3"}>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-1.5 text-foreground">
            <Calculator className="w-4 h-4 text-[#113682]" />
            Rotondi-Donner Sample Size
          </CardTitle>
          <Badge variant="outline" className="text-[11px] font-mono">
            95% CI Width
          </Badge>
        </div>
        {!compact && (
          <CardDescription className="text-xs">
            Live precision-based item count planner for inter-rater agreement verification.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className={compact ? "p-3 pt-1 space-y-3" : "space-y-4"}>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <Label htmlFor="ss-raters" className="text-xs">
              Raters / item
            </Label>
            <Input
              id="ss-raters"
              type="number"
              min={2}
              max={50}
              step={1}
              value={targetRaters}
              onChange={(e) => setTargetRaters(parseInt(e.target.value, 10) || 2)}
              className="h-8 text-xs font-mono tabular-nums"
              data-testid="input-sample-size-raters"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-agreement" className="text-xs">
              Expected alpha
            </Label>
            <Input
              id="ss-agreement"
              type="number"
              min={0.05}
              max={0.99}
              step="any"
              value={expectedAgreement}
              onChange={(e) => setExpectedAgreement(Number(e.target.value))}
              className="h-8 text-xs font-mono tabular-nums"
              data-testid="input-sample-size-agreement"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-prevalence" className="text-xs">
              Prevalence
            </Label>
            <Input
              id="ss-prevalence"
              type="number"
              min={0.05}
              max={0.95}
              step="any"
              value={expectedPrevalence}
              onChange={(e) => setExpectedPrevalence(Number(e.target.value))}
              className="h-8 text-xs font-mono tabular-nums"
              data-testid="input-sample-size-prevalence"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-ci-width" className="text-xs">
              Target CI width
            </Label>
            <Input
              id="ss-ci-width"
              type="number"
              min={0.02}
              max={0.8}
              step="any"
              value={desiredCiWidth}
              onChange={(e) => setDesiredCiWidth(Number(e.target.value))}
              className="h-8 text-xs font-mono tabular-nums"
              data-testid="input-sample-size-ci-width"
            />
          </div>
        </div>

        {error ? (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : (
          <div className="rounded-md border border-border bg-muted/40 p-3 space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide">
                  Required Items
                </p>
                <p
                  className="text-xl font-semibold font-mono tabular-nums text-[#113682]"
                  data-testid="text-sample-size-items"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin inline" />
                  ) : (
                    result?.requiredItems ?? "-"
                  )}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide">
                  Total Reviews
                </p>
                <p
                  className="text-xl font-semibold font-mono tabular-nums text-foreground"
                  data-testid="text-sample-size-reviews"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin inline" />
                  ) : (
                    result?.totalReviews ?? "-"
                  )}
                </p>
              </div>
            </div>
            {result?.notes && (
              <p className="text-[11px] text-muted-foreground leading-snug">{result.notes}</p>
            )}
          </div>
        )}

        {onApplyToStudyPlan && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full h-8 text-xs gap-1.5"
            onClick={handleApply}
            disabled={!!error || loading}
            data-testid="button-apply-study-plan"
          >
            {applied ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#005B33]" />
                Saved to Study Plan
              </>
            ) : (
              "Apply to Campaign Study Plan"
            )}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
