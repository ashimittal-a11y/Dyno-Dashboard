/**
 * DYNO 2.0 — Master Prompt 2, Stage 3: DYNO ACTIONS Engine.
 * Tagline: Turn Insights into Action.
 *
 * Converts verified Dyno Radar alerts into prioritized, strictly advisory
 * recommendations across E-commerce, Merchandising, Finance, Marketing, and Operations.
 * NEVER auto-creates POs, sends emails, changes prices/inventory/ads, or modifies targets.
 */

export const generateAdvisoryActionsFromRadar = (radarResult = {}) => {
  const alerts = radarResult?.alerts || [];
  return alerts.map((a) => {
    const priority =
      a.severity === 'Critical'
        ? 'P1 - Critical'
        : a.severity === 'Warning'
          ? 'P2 - High'
          : 'P3 - Opportunity';

    let expectedBenefit = 'Improved operational visibility and risk containment.';
    if (a.category === 'Inventory Radar') {
      expectedBenefit = 'Protect bestseller revenue velocity and reduce capital tied in non-moving stock.';
    } else if (a.category === 'Finance Radar') {
      expectedBenefit = 'Improve net revenue realization and identify avoidable return/RTO leakage.';
    } else if (a.category === 'Target Radar') {
      expectedBenefit = 'Close projected monthly revenue variance through focused daily run-rate recovery.';
    } else if (a.category === 'Opportunity Radar') {
      expectedBenefit = 'Capture accelerating SKU demand while stock cover remains healthy.';
    } else if (a.category === 'Data Health Radar') {
      expectedBenefit = 'Restore complete, verified source data coverage across dashboard sections.';
    }

    return {
      sourceAlertId: a.alertId,
      title: `${a.category}: ${a.entity}`,
      department: a.department || 'Operations',
      priority,
      sourceSection: a.sourceSection || 'dashboard',
      supportingMetrics: {
        actualMetric: a.actualMetric,
        thresholdUsed: a.thresholdUsed,
        ...(a.evidence || {}),
      },
      reason: a.explanation,
      expectedBenefit,
      recommendedAction: a.recommendedNextStep,
      beforeMetric: a.actualMetric,
      status: 'Open',
      advisoryOnly: true,
    };
  });
};
