import { describe, expect, it } from 'vitest';
import { acceptanceOf, priorityOfCard, stageOfCard, systemOfCard, textOfHtml } from '@shared/rules/cards';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

/** Azure keeps a card's text as HTML; the app shows it as plain text. */

describe('what a card says, in plain text', () => {
  it('keeps paragraphs and line breaks, and drops tags, styles and entities', () => {
    expect(textOfHtml('<div>O juro do boleto vencido está <b>errado</b>.</div><div><br></div><div>Ver&nbsp;a planilha &amp; o contrato.</div>')).toBe(
      'O juro do boleto vencido está errado.\n\nVer a planilha & o contrato.',
    );
    expect(textOfHtml('<p style="color:red">Um</p><style>p{}</style><p>Dois &#8212; tr&ecirc;s &#x2713;</p>')).toBe('Um\nDois — tr&ecirc;s ✓');
    expect(textOfHtml('')).toBe('');
  });

  it('reads the criteria as one per line, from a list or from lines', () => {
    expect(acceptanceOf('<ul><li>O juro bate com a planilha.</li><li>O total desconta os estornos.</li></ul>')).toEqual([
      'O juro bate com a planilha.',
      'O total desconta os estornos.',
    ]);
    expect(acceptanceOf('<div>- Primeiro</div><div>• Segundo</div>')).toEqual(['Primeiro', 'Segundo']);
    expect(acceptanceOf('')).toEqual([]);
  });
});

describe('where a card goes', () => {
  const sample = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));

  it('goes to the system whose cards are in its project, and by the board its area is named after when several are', () => {
    expect(systemOfCard(sample.systems, { project: 'Gestão de Demandas', area: 'Gestão de Demandas\\Approver' })?.id).toBe('approver');
    expect(systemOfCard(sample.systems, { project: 'Gestão de Demandas', area: 'Gestão de Demandas\\Pagamentos' })?.id).toBe('portal');
    expect(systemOfCard(sample.systems, { project: 'Outro', area: 'Outro' })).toBeUndefined();
  });

  it('puts the task where the card is, and Azure’s four priorities in the app’s three', () => {
    expect([stageOfCard('proposed'), stageOfCard('in-progress'), stageOfCard('resolved'), stageOfCard('completed'), stageOfCard('removed')]).toEqual([
      'todo',
      'doing',
      'doing',
      'done',
      'done',
    ]);
    expect([priorityOfCard(1), priorityOfCard(2), priorityOfCard(3), priorityOfCard(4), priorityOfCard(undefined)]).toEqual([1, 2, 3, 3, 2]);
  });
});
