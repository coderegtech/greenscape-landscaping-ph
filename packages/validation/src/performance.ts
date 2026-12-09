// Performance: quarterly KPIs (computed) and one manager review per employee per quarter.
import { z } from 'zod';

export const Quarter = z.string().regex(/^\d{4}-Q[1-4]$/, 'Use a quarter like 2026-Q4');
export const PerformanceReviewInput = z.object({
  rating: z.coerce.number().int().min(1, 'Pick a rating from 1 to 5').max(5, 'Pick a rating from 1 to 5'),
  notes: z.string().trim().min(10, 'Write at least a sentence').max(4000),
});
export type PerformanceReviewInput = z.infer<typeof PerformanceReviewInput>;
export const RATING_LABELS = { 1: 'Needs significant improvement', 2: 'Needs improvement', 3: 'Meets expectations', 4: 'Exceeds expectations', 5: 'Outstanding' } as const;
