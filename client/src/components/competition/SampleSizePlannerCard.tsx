import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import { Calculator, Loader2 } from "lucide-react";
import type { SampleSizeRequest, SampleSizeResponse } from "@shared/statsTypes";

export function SampleSizePlannerCard({
  defaultRaters = 3,
}: {
  defaultRaters?: number;
}) {
  const [targetRaters, setTargetRaters] = useState(String(Math.max(2, defaultRaters)));
  const [expectedAgreement, setExpectedAgreement] = useState("0.80");
  const [expectedPrevalence, setExpectedPrevalence] = useState("0.50");
  const [desiredCiWidth, setDesiredCiWidth] = useState("0.15");
  const [result, setResult] = useState<SampleSizeResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const calcMutation = useMutation({
    mutationFn: async (payload: SampleSizeRequest) => {
      const res = await apiRequest("POST", "/api/stats/sample-size", payload);
      return (await res.json()) as SampleSizeResponse;
    },
    onSuccess: (data) => {
      setErrorMsg(null);
      setResult(data);
    },
    onError: (err: Error) => {
      setErrorMsg(err?.message || "Invalid sample-size parameters.");
    },
  });

  const handleCalculate = (e: React.FormEvent) => {
    e.preventDefault();
    calcMutation.mutate({
      targetRaters: Number(targetRaters),
      expectedAgreement: Number(expectedAgreement),
      expectedPrevalence: Number(expectedPrevalence),
      desiredCiWidth: Number(desiredCiWidth),
    });
  };

  return (
    <Card className="border-card-border" data-testid="card-sample-size-planner">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold flex items-center gap-2">
          <Calculator className="w-4 h-4 text-primary" />
          Rotondi-Donner Sample-Size Planner
        </CardTitle>
        <CardDescription className="text-xs">
          Estimate required items and total expert reviews to achieve a target 95% confidence interval width for inter-rater agreement.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleCalculate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="space-y-1">
            <Label htmlFor="ss-raters" className="text-xs">Target Raters</Label>
            <Input
              id="ss-raters"
              type="number"
              min={2}
              max={50}
              value={targetRaters}
              onChange={(e) => setTargetRaters(e.target.value)}
              className="font-mono text-sm"
              data-testid="input-sample-size-raters"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-agreement" className="text-xs">Expected Kappa (0-1)</Label>
            <Input
              id="ss-agreement"
              type="number"
              step="0.01"
              min={0.05}
              max={0.99}
              value={expectedAgreement}
              onChange={(e) => setExpectedAgreement(e.target.value)}
              className="font-mono text-sm"
              data-testid="input-sample-size-agreement"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-prevalence" className="text-xs">Prevalence (0-1)</Label>
            <Input
              id="ss-prevalence"
              type="number"
              step="0.01"
              min={0.05}
              max={0.95}
              value={expectedPrevalence}
              onChange={(e) => setExpectedPrevalence(e.target.value)}
              className="font-mono text-sm"
              data-testid="input-sample-size-prevalence"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ss-ci-width" className="text-xs">Desired CI Width</Label>
            <Input
              id="ss-ci-width"
              type="number"
              step="0.01"
              min={0.02}
              max={0.8}
              value={desiredCiWidth}
              onChange={(e) => setDesiredCiWidth(e.target.value)}
              className="font-mono text-sm"
              data-testid="input-sample-size-ci-width"
            />
          </div>
          <Button
            type="submit"
            disabled={calcMutation.isPending}
            className="w-full gap-1.5"
            data-testid="button-calculate-sample-size"
          >
            {calcMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            Calculate
          </Button>
        </form>

        {errorMsg && (
          <p className="text-xs text-destructive" role="alert" data-testid="text-sample-size-error">
            {errorMsg}
          </p>
        )}

        {result && (
          <div
            className="rounded-lg border border-primary/30 bg-primary/[0.03] p-4 flex flex-wrap items-center justify-between gap-4"
            data-testid="panel-sample-size-result"
          >
            <div className="flex items-center gap-6 flex-wrap">
              <div>
                <p className="text-xs text-muted-foreground">Required Items</p>
                <p className="text-2xl font-semibold font-mono tabular-nums text-foreground" data-testid="value-required-items">
                  {result.requiredItems}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Expert Reviews</p>
                <p className="text-2xl font-semibold font-mono tabular-nums text-foreground" data-testid="value-total-reviews">
                  {result.totalReviews}
                </p>
              </div>
            </div>
            <div className="space-y-1 text-right">
              <Badge variant="outline" className="font-mono text-[11px]">
                {result.method}
              </Badge>
              {result.notes && (
                <p className="text-xs text-muted-foreground max-w-md">{result.notes}</p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
