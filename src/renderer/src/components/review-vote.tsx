import { Check } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ReviewRequest, ReviewVote } from '@shared/domain/model';
import { Button, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const v = t.reviewRequests.vote;

const VOTE_TONE: Record<Exclude<ReviewVote, 'none'>, Tone> = { approved: 'ok', suggestions: 'ok', waiting: 'warn', rejected: 'danger' };

/** O voto que a pessoa já deu, como uma etiqueta; nada quando ainda não votou. */
export function ReviewVotePill({ vote }: { vote: ReviewVote }): ReactNode {
  return vote === 'none' ? null : <Pill tone={VOTE_TONE[vote]}>{v.yours[vote]}</Pill>;
}

/**
 * Votar num pull request sem ir ao Azure: "Aprovar" à vista, e os outros votos
 * do Azure (com sugestões, aguardar o autor, rejeitar, tirar o voto) atrás de
 * "Outro voto". O voto vai na hora; o que o Azure recusar aparece aqui, nas
 * palavras dele.
 */
export function ReviewVoteButtons({ request, size = 'sm', onVoted }: { request: ReviewRequest; size?: 'sm' | 'md'; onVoted?: (vote: ReviewVote) => void }): ReactNode {
  const { api, features, notify } = useApp();
  const [busy, setBusy] = useState<ReviewVote | null>(null);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!features.azure) return null;

  async function cast(vote: ReviewVote): Promise<void> {
    setBusy(vote);
    setProblem(null);
    try {
      const result = await api.voteOnReview(request.id, vote);
      if (result.ok) {
        setMore(false);
        notify(v.done[vote](request.title));
        onVoted?.(vote);
      } else if (result.why === 'refused') setProblem(result.said ? v.refused(result.said) : v.refusedPlain);
      else if (result.why === 'gone') setProblem(v.gone);
      else setProblem(v.offline);
    } catch {
      setProblem(v.offline);
    } finally {
      setBusy(null);
    }
  }

  const others: ReviewVote[] = (['suggestions', 'waiting', 'rejected', 'none'] as const).filter((vote) => vote !== request.vote);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {request.vote !== 'approved' ? (
          <Button
            size={size}
            variant="primary"
            icon={<Check aria-hidden className="size-4" />}
            aria-label={v.approveNamed(request.title)}
            busy={busy === 'approved'}
            disabled={busy !== null}
            onClick={() => void cast('approved')}
          >
            {v.approve}
          </Button>
        ) : null}
        <Button size={size} variant="ghost" aria-expanded={more} aria-label={v.othersNamed(request.title)} disabled={busy !== null} onClick={() => setMore((open) => !open)}>
          {v.others}
        </Button>
      </div>
      {more ? (
        <div role="group" aria-label={v.othersNamed(request.title)} className="flex flex-wrap items-center gap-2">
          {others.map((vote) =>
            vote === 'none' && request.vote === 'none' ? null : (
              <Button key={vote} size="sm" variant="secondary" busy={busy === vote} disabled={busy !== null} onClick={() => void cast(vote)}>
                {v.choices[vote as Exclude<ReviewVote, 'approved'>]}
              </Button>
            ),
          )}
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
