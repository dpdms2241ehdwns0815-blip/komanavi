/**
 * Shared Instagram-style engagement thresholds for comment and post-like notifications.
 * Notifications fire once when a post reaches one of these milestone counts rather than on every action.
 */
export const ENGAGEMENT_MILESTONES: readonly number[] = [
  5, 10, 25, 50, 100, 250, 500, 1000,
];

const MILESTONE_SET = new Set<number>(ENGAGEMENT_MILESTONES);

export function isEngagementMilestone(count: number): boolean {
  return Number.isInteger(count) && MILESTONE_SET.has(count);
}
