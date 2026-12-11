import type { Release } from '../domain/model';
import type { ReleaseOutline } from '../domain/delivery/release-contents';
import { configFiles, databaseFiles } from '../domain/delivery/release-contents';
import { t } from './textos';

/**
 * "Copiar tudo": a Subida anotada num texto só, em Markdown, para colar no
 * Teams, no e-mail ou no card. As datas vão por extenso, no horário de
 * Brasília, porque o texto sai do app.
 */

const brasilia = (iso: string): string =>
  `${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', '')} (Brasília)`;

export function releaseSheet(input: { release: Pick<Release, 'name' | 'status' | 'scheduledFor' | 'notes'>; outline: ReleaseOutline; scheduledBy: { by?: string; at: string } }): string {
  const d = t.releaseDetail;
  const s = d.sheet;
  const { release, outline, scheduledBy } = input;
  const lines: string[] = [`## ${s.title(release.name)}`, '', `- ${s.status(t.release.status[release.status])}`];
  if (release.scheduledFor) lines.push(`- ${s.when(brasilia(release.scheduledFor))}`);
  lines.push(`- ${s.scheduledBy(scheduledBy.by ?? d.you, brasilia(scheduledBy.at))}`);

  lines.push('', `### ${s.cards}`);
  for (const card of outline.cards) {
    const head = [card.cardId === undefined ? null : `#${card.cardId}`, card.type ? `(${card.type})` : null, card.title].filter(Boolean).join(' ');
    const consent = card.consent ? (card.consent.kind === 'client' ? d.consent.client(card.consent.by) : d.consent.developer(card.consent.by)) : d.consent.none;
    lines.push(`- ${head} · ${consent}`);
    for (const document of card.documents) lines.push(`  - ${t.documentKind[document.kind]}: ${document.title}`);
  }

  lines.push('', `### ${s.repositories}`);
  for (const repository of outline.repositories) {
    const where = [s.route(repository.branch, repository.base), repository.commit ? s.commit(repository.commit.slice(0, 8)) : null, repository.pipeline ? s.pipeline(repository.pipeline.name, repository.pipeline.stage) : null]
      .filter(Boolean)
      .join(', ');
    lines.push('', `**${repository.repository}**: ${where}`);
    const contents = repository.contents;
    if (contents && contents.packages.length > 0) {
      lines.push(`- ${s.packages}:`);
      for (const change of contents.packages) {
        const versions = change.change === 'updated' ? d.packageFrom(change.from ?? '?', change.to ?? '?') : (change.to ?? change.from ?? '');
        lines.push(`  - ${change.name} ${versions} (${d.change[change.change]}${change.dev ? `, ${d.dev}` : ''})`.replace(/\s+\(/, ' ('));
      }
    }
    const database = contents ? databaseFiles(contents.files) : [];
    if (database.length > 0) lines.push(`- ${s.database}: ${database.map((file) => `\`${file.path}\``).join(', ')}`);
    const config = contents ? configFiles(contents.files) : [];
    if (config.length > 0) lines.push(`- ${s.config}: ${config.map((file) => `\`${file.path}\``).join(', ')}`);
    const commits = repository.picked.flatMap((entry) => entry.commits);
    if (commits.length > 0) {
      lines.push(`- ${s.commits}:`);
      for (const commit of commits) lines.push(`  - \`${commit.sha.slice(0, 8)}\` ${commit.subject}`);
    }
  }

  if (outline.leftOut.length > 0) {
    lines.push('', `### ${s.leftOut}`);
    for (const commit of outline.leftOut) lines.push(`- \`${commit.sha.slice(0, 8)}\` ${commit.subject} (${commit.repository})`);
  }
  if (release.notes) lines.push('', `### ${s.notes}`, '', release.notes.text);
  return `${lines.join('\n')}\n`;
}
