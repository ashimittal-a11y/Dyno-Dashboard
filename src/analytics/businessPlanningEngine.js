/**
 * DYNO 2.0 — Stage 9: Business Planning & Targets Engine.
 *
 * STRICT RULES:
 * - Preserves ALL existing approved annual & monthly GOALS unchanged.
 * - Never silently modifies any target value.
 * - Provides read-only Target Version History prototype for future governance.
 */

const DAYS_IN_MONTH = {
  January: 31, February: 28, March: 31, April: 30, May: 31, June: 30,
  July: 31, August: 31, September: 30, October: 31, November: 30, December: 31,
};

export const computeBusinessPlanningMetrics = ({
  salesData = [],
  goals = {},
  targetMonth = 'April',
  daysElapsed = null,
} = {}) => {
  const monthGoal = goals[targetMonth] || goals.All || { revenue: 0, units: 0, asp: 0 };
  const fyGoal = goals.All || { revenue: 0, units: 0, asp: 0 };

  const monthRows = (salesData || []).filter((r) => {
    if (targetMonth === 'All') return true;
    return String(r.monthName || r.month || '').toLowerCase() === String(targetMonth).toLowerCase();
  });

  const achievedMonthRev = monthRows.reduce((s, r) => s + (parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0), 0);
  const achievedMonthUnits = monthRows.length;
  const achievedFyRev = (salesData || []).reduce((s, r) => s + (parseFloat(r.priceVal ?? r.new_sp ?? 0) || 0), 0);

  const totalDays = DAYS_IN_MONTH[targetMonth] || 30;
  // Deduce days elapsed from distinct transaction dates if not explicitly provided
  let elapsed = Number(daysElapsed);
  if (!elapsed || elapsed < 1) {
    const distinctDays = new Set(
      monthRows.map((r) => String(r.formattedDate || r.order_date || '').slice(0, 10)).filter(Boolean)
    );
    elapsed = Math.min(totalDays, Math.max(1, distinctDays.size));
  }
  const remainingDays = Math.max(0, totalDays - elapsed);

  const targetMonthRev = Number(monthGoal.revenue) || 0;
  const remainingTargetRev = Math.max(0, targetMonthRev - achievedMonthRev);
  const currentDailyPace = elapsed > 0 ? achievedMonthRev / elapsed : 0;
  const requiredDailyRunRate = remainingDays > 0 ? remainingTargetRev / remainingDays : remainingTargetRev;
  const projectedMonthEndRev = currentDailyPace * totalDays;
  const targetVarianceINR = projectedMonthEndRev - targetMonthRev;
  const targetVariancePct = targetMonthRev > 0 ? Number(((targetVarianceINR / targetMonthRev) * 100).toFixed(1)) : 0;
  const achievementPct = targetMonthRev > 0 ? Number(((achievedMonthRev / targetMonthRev) * 100).toFixed(1)) : 0;
  const fyAchievementPct = (Number(fyGoal.revenue) || 0) > 0 ? Number(((achievedFyRev / Number(fyGoal.revenue)) * 100).toFixed(1)) : 0;

  const dailyGapINR = Math.max(0, requiredDailyRunRate - currentDailyPace);
  const recoveryPlan =
    remainingTargetRev <= 0
      ? 'Monthly target already achieved! Focus on margin preservation and bestseller stock protection.'
      : remainingDays === 0
        ? `Month closed with ₹${Math.round(remainingTargetRev).toLocaleString('en-IN')} shortfall vs target.`
        : dailyGapINR <= 0
          ? `On track! Current pace (₹${Math.round(currentDailyPace).toLocaleString('en-IN')}/day) exceeds required RDRR (₹${Math.round(requiredDailyRunRate).toLocaleString('en-IN')}/day).`
          : `Need +₹${Math.round(dailyGapINR).toLocaleString('en-IN')}/day above current pace across remaining ${remainingDays} day(s) to close gap.`;

  return {
    targetMonth,
    totalDays,
    daysElapsed: elapsed,
    remainingDays,
    monthly: {
      targetRevenue: Math.round(targetMonthRev),
      achievedRevenue: Math.round(achievedMonthRev),
      achievedUnits: achievedMonthUnits,
      remainingTarget: Math.round(remainingTargetRev),
      achievementPct,
      currentDailyPace: Math.round(currentDailyPace),
      requiredDailyRunRate: Math.round(requiredDailyRunRate),
      projectedMonthEnd: Math.round(projectedMonthEndRev),
      varianceINR: Math.round(targetVarianceINR),
      variancePct: targetVariancePct,
    },
    fy: {
      targetRevenue: Math.round(Number(fyGoal.revenue) || 0),
      achievedRevenue: Math.round(achievedFyRev),
      achievementPct: fyAchievementPct,
    },
    recoveryPlan,
    targetVersionHistoryPrototype: [
      {
        version: 'v1.0 (Approved Baseline)',
        effectiveFY: 'FY26-27',
        annualRevenueTarget: Math.round(Number(fyGoal.revenue) || 0),
        status: 'Active · Locked',
        note: 'Original approved GOALS table preserved unchanged (read-only governance prototype).',
      },
    ],
  };
};
