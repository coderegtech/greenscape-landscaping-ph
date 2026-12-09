import { Star } from 'lucide-react';
import { RATING_LABELS } from '@greenscape/validation';

/** A 1–5 rating as stars, with its words for screen readers. */
export function Stars({ rating }: { rating: number }) {
  return (
    <span className="tone-orange inline-flex items-center gap-0.5" role="img" aria-label={`${rating} of 5: ${RATING_LABELS[rating as keyof typeof RATING_LABELS]}`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} aria-hidden className={`size-4 ${i <= rating ? 'fill-(--tone-ink) text-(--tone-ink)' : 'text-rule-strong'}`} />)}
    </span>
  );
}
