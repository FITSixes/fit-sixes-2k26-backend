export interface RegistrationPlan {
  code: string;
  label: string;
  mensTeams: number;
  womensTeams: number;
  teamFeeLkr: number;
  /** Separate partnership fee included in the total. Currently 0 for every plan. */
  partnerFeeLkr: number;
  totalFeeLkr: number;
}

function plan<const C extends string>(
  code: C,
  label: string,
  mensTeams: number,
  womensTeams: number,
  teamFeeLkr: number,
  partnerFeeLkr = 0,
) {
  return {
    code,
    label,
    mensTeams,
    womensTeams,
    teamFeeLkr,
    partnerFeeLkr,
    totalFeeLkr: teamFeeLkr + partnerFeeLkr,
  };
}

/**
 * Company registration options. Prices from the official FIT SIXES 2K26 team registration
 * guidelines, revised on 9 December 2026: multi-team plans no longer add a separate Bronze
 * Partnership fee, so each total is the plan price.
 */
export const REGISTRATION_PLANS = [
  plan('SINGLE_MENS', "Single team (men's)", 1, 0, 30_000),
  plan('SINGLE_WOMENS', "Single team (women's)", 0, 1, 30_000),
  plan('COMBO', "Combo offer (men's + women's)", 1, 1, 50_000),
  plan('MENS_2', "Two men's teams", 2, 0, 55_000),
  plan('WOMENS_2', "Two women's teams", 0, 2, 55_000),
  plan('MENS_2_WOMENS_1', "Two men's teams + one women's team", 2, 1, 75_000),
  plan('MENS_1_WOMENS_2', "One men's team + two women's teams", 1, 2, 75_000),
  plan('MENS_2_WOMENS_2', "Two men's teams + two women's teams", 2, 2, 90_000),
] as const satisfies readonly RegistrationPlan[];

export type RegistrationPlanCode = (typeof REGISTRATION_PLANS)[number]['code'];

export const REGISTRATION_PLAN_CODES = REGISTRATION_PLANS.map((entry) => entry.code);

/** Splits a plan total into whole-rupee team shares that always add up to the total. */
export function splitPlanFee(totalFeeLkr: number, teamCount: number): number[] {
  const share = Math.floor(totalFeeLkr / teamCount);
  const remainder = totalFeeLkr - share * teamCount;
  return Array.from({ length: teamCount }, (_, index) => share + (index < remainder ? 1 : 0));
}
