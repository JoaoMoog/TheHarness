import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Task } from '../../domain/model';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { agentGuideOf, withGuide } from '../../domain/ai/agent-guides';
import { LESSON_THEMES, lessonCandidates, lessonLine, reviewRemarks } from '../../domain/review/lessons';
import type { ReviewLesson } from '../../domain/review/lessons';
import type { BugOrigin } from '../../domain/tasks/bug-origin';
import * as brain from '../../domain/brain/brain-state';
import { changeTask } from '../../domain/connections/connected-state';
import { t } from '../../presentation/textos';

/**
 * Aprender com o que deu errado: as regras que a revisão aprendeu (a pessoa
 * aprova, o revisor de IA passa a cobrar e o Cérebro guarda) e a ligação entre
 * um bug e a entrega de onde ele veio. Nada vai para o Azure.
 */

export interface LearningHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
}

export type LearningActions = Pick<MaestroApi, 'adoptLesson' | 'dismissLesson' | 'dropLesson' | 'judgeBugOrigin'>;

const MAX_RULE = 300;

/** O "deve" do revisor com a linha a mais (ou a menos). */
function withReviewerLine(snapshot: Snapshot, line: string, add: boolean): Snapshot {
  const guide = agentGuideOf(snapshot.settings, 'code-reviewer');
  const lines = guide.does.split(/\r?\n/).filter((each) => each.trim() && each.trim() !== line.trim());
  const does = (add ? [...lines, line] : lines).join('\n');
  return {
    ...snapshot,
    settings: {
      ...snapshot.settings,
      agentGuides: withGuide(snapshot.settings.agentGuides, 'code-reviewer', {
        ...guide,
        does,
      }),
    },
  };
}

const withLesson = (snapshot: Snapshot, key: string, lesson: ReviewLesson | null): Snapshot => {
  const others = (snapshot.reviewLessons ?? []).filter((each) => each.key !== key);
  return { ...snapshot, reviewLessons: lesson ? [lesson, ...others] : others };
};

export function learningActions(host: LearningHost): LearningActions {
  const { read, write } = host;

  /** A regra sugerida desta chave, como a tela a mostra agora. */
  const candidateOf = (snapshot: Snapshot, key: string) =>
    lessonCandidates(reviewRemarks(snapshot), snapshot.reviewLessons ?? [], new Date(host.context().now)).find((candidate) => candidate.key === key);

  return {
    async adoptLesson(key, rule) {
      let snapshot = read();
      const candidate = candidateOf(snapshot, key);
      const text = (rule ?? candidate?.rule ?? LESSON_THEMES.find((theme) => theme.id === key)?.rule ?? '').trim().slice(0, MAX_RULE);
      if (!text) throw new Error(`Unknown lesson "${key}".`);
      const previous = snapshot.reviewLessons?.find((each) => each.key === key);
      // Uma regra adotada de novo (com outro texto) troca a linha antiga.
      if (previous?.status === 'adopted') snapshot = withReviewerLine(snapshot, lessonLine(previous.rule), false);
      if (previous?.noteId) snapshot = brain.forgetNote(snapshot, previous.noteId, host.context());
      snapshot = withReviewerLine(snapshot, lessonLine(text), true);
      // O Cérebro guarda a regra: ela vai junto com os pedidos, e quem chega a encontra.
      const systemId = candidate && candidate.systemIds.length === 1 ? candidate.systemIds[0] : undefined;
      const saved = brain.saveNote(
        snapshot,
        {
          text: t.learning.noteText(text),
          kind: 'preference',
          ...(systemId ? { systemId } : {}),
        },
        host.context(),
      );
      snapshot = saved.snapshot;
      write(
        withLesson(snapshot, key, {
          key,
          rule: text,
          status: 'adopted',
          at: host.context().now,
          count: candidate?.count ?? 0,
          noteId: saved.result.id,
        }),
      );
    },

    async dismissLesson(key) {
      const snapshot = read();
      const candidate = candidateOf(snapshot, key);
      write(
        withLesson(snapshot, key, {
          key,
          rule: candidate?.rule ?? key,
          status: 'dismissed',
          at: host.context().now,
          count: candidate?.count ?? 0,
        }),
      );
    },

    async dropLesson(key) {
      let snapshot = read();
      const lesson = snapshot.reviewLessons?.find((each) => each.key === key);
      if (!lesson) return;
      if (lesson.status === 'adopted') snapshot = withReviewerLine(snapshot, lessonLine(lesson.rule), false);
      if (lesson.noteId && snapshot.brain.some((note) => note.id === lesson.noteId)) snapshot = brain.forgetNote(snapshot, lesson.noteId, host.context());
      write(withLesson(snapshot, key, null));
    },

    async judgeBugOrigin(bugId, originId, verdict) {
      let snapshot = read();
      const bug = snapshot.tasks.find((task) => task.id === bugId);
      const origin = snapshot.tasks.find((task) => task.id === originId);
      if (!bug) throw new Error(`Unknown task "${bugId}".`);
      const kept = (bug.bugOrigins ?? []).filter((each) => each.taskId !== originId && !(verdict === 'confirmed' && each.verdict === 'confirmed'));
      const entry: BugOrigin | undefined = verdict
        ? {
            taskId: originId,
            title: origin?.title ?? bug.bugOrigins?.find((each) => each.taskId === originId)?.title ?? '',
            ...(origin?.cardId ? { cardId: origin.cardId } : {}),
            verdict,
            at: host.context().now,
          }
        : undefined;
      const next: Task['bugOrigins'] = entry ? [entry, ...kept] : kept;
      const history = verdict === 'confirmed' && origin ? t.learning.history.linked(origin.title) : verdict === null ? t.learning.history.unlinked : undefined;
      snapshot = changeTask(snapshot, bugId, (task) => {
        const { bugOrigins: _old, ...rest } = task;
        return {
          ...rest,
          ...(next.length > 0 ? { bugOrigins: next } : {}),
          ...(history
            ? {
                history: [{ at: host.context().now, text: history }, ...task.history],
              }
            : {}),
        };
      });
      // Um bug confirmado vira uma armadilha conhecida no Cérebro: quem mexer nessa parte de novo fica sabendo.
      if (verdict === 'confirmed' && origin) {
        snapshot = brain.saveNote(
          snapshot,
          {
            text: t.learning.careful(origin.title, bug.title),
            kind: 'careful',
            ...(origin.systemId ? { systemId: origin.systemId } : {}),
            repositoryIds: origin.repositories.map((entry) => entry.repositoryId),
          },
          host.context(),
        ).snapshot;
      }
      write(snapshot);
    },
  };
}
