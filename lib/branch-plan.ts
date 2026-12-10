import { planTier } from "./pos-access";
export function isBusinessPlan(slug?: string) { return planTier(slug) === "business"; }
