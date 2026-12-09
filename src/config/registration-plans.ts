export interface RegistrationPlan {
  code: string;
  label: string;
  mensTeams: number;
  womensTeams: number;
  teamFeeLkr: number;
  /** Bronze Partnership fee included in the total; 0 for plans without it. */
  partnerFeeLkr: number;
  totalFeeLkr: number;
  includesBronzePartnership: boolean;
  /** Teams the company gets free compared with buying them separately. */
  freeTeams: number;
}

/** Flat Bronze Partnership fee from the official sponsorship guidelines. */
export const BRONZE_PARTNERSHIP_FEE_LKR = 50_000;

function plan<const C extends string>(
  code: C,
  label: string,
  mensTeams: number,
  womensTeams: number,
  teamFeeLkr: number,
) {
  return {
    code,
    label,
    mensTeams,
    womensTeams,
    teamFeeLkr,
    partnerFeeLkr: 0,
    totalFeeLkr: teamFeeLkr,
    includesBronzePartnership: false,
    freeTeams: 0,
  };
}

function bronzePlan<const C extends string>(
  code: C,
  label: string,
  mensTeams: number,
  womensTeams: number,
  teamFeeLkr: number,
  freeTeams: number,
) {
  return {
    code,
    label: `${label} + Bronze Partnership`,
    mensTeams,
    womensTeams,
    teamFeeLkr,
    partnerFeeLkr: BRONZE_PARTNERSHIP_FEE_LKR,
    totalFeeLkr: teamFeeLkr + BRONZE_PARTNERSHIP_FEE_LKR,
    includesBronzePartnership: true,
    freeTeams,
  };
}

/**
 * Company registration options. Multi-team plans come in two versions: the plain price
 * (revised 9 December 2026) and the original price that includes a Bronze Partnership,
 * where the partnership pays for one or two of the teams.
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
  bronzePlan('MENS_2_BRONZE', "Two men's teams", 2, 0, 30_000, 1),
  bronzePlan('WOMENS_2_BRONZE', "Two women's teams", 0, 2, 30_000, 1),
  bronzePlan('MENS_2_WOMENS_1_BRONZE', "Two men's teams + one women's team", 2, 1, 50_000, 1),
  bronzePlan('MENS_1_WOMENS_2_BRONZE', "One men's team + two women's teams", 1, 2, 50_000, 1),
  bronzePlan('MENS_2_WOMENS_2_BRONZE', "Two men's teams + two women's teams", 2, 2, 50_000, 2),
] as const satisfies readonly RegistrationPlan[];

export type RegistrationPlanCode = (typeof REGISTRATION_PLANS)[number]['code'];

export const REGISTRATION_PLAN_CODES = REGISTRATION_PLANS.map((entry) => entry.code);

/** Splits a plan total into whole-rupee team shares that always add up to the total. */
export function splitPlanFee(totalFeeLkr: number, teamCount: number): number[] {
  const share = Math.floor(totalFeeLkr / teamCount);
  const remainder = totalFeeLkr - share * teamCount;
  return Array.from({ length: teamCount }, (_, index) => share + (index < remainder ? 1 : 0));
}
