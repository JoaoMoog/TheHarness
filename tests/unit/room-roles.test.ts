import { describe, expect, it } from 'vitest';
import { BLOCK_COLUMN, ROOM_BLOCKS, normalizeLayout, toggleBlock, visibleBlocks } from '../../src/shared/domain/control/layout';
import { ROOM_ROLES, layoutForRole, matchesRole, roleBlocks } from '../../src/shared/domain/control/roles';

describe('Sala por papel', () => {
  it('o dev fica com a Sala Completa', () => {
    const layout = layoutForRole('dev');
    expect(layout.mode).toBe('complete');
    expect(matchesRole(layout)).toBe(true);
  });

  it('cada papel mostra só os blocos dele, cada um no seu lugar, e esconde o resto', () => {
    for (const role of ROOM_ROLES.filter((each) => each !== 'dev')) {
      const layout = layoutForRole(role);
      const shown = (['top', 'side', 'main'] as const).flatMap((column) => visibleBlocks(layout, column));
      expect(new Set(shown)).toEqual(new Set(roleBlocks(role)));
      expect(layout.order).toHaveLength(ROOM_BLOCKS.length);
      for (const column of ['top', 'side', 'main'] as const) {
        expect(visibleBlocks(layout, column).every((block) => BLOCK_COLUMN[block] === column)).toBe(true);
      }
    }
  });

  it('o QA não vê custos nem projetos; o líder vê custos e o time; o PO vê projetos', () => {
    expect(roleBlocks('qa')).not.toContain('awsCost');
    expect(roleBlocks('qa')).toContain('health');
    expect(roleBlocks('lead')).toEqual(expect.arrayContaining(['team', 'awsCost', 'forecasts']));
    expect(roleBlocks('po')).toContain('forecasts');
    expect(roleBlocks('po')).not.toContain('feed');
  });

  it('blocos que não existem nesta versão são pulados', () => {
    for (const role of ROOM_ROLES) expect(roleBlocks(role).every((block) => (ROOM_BLOCKS as readonly string[]).includes(block))).toBe(true);
  });

  it('o papel é guardado e lido de volta, e mexer num bloco diz "ajustada"', () => {
    const layout = normalizeLayout(JSON.parse(JSON.stringify(layoutForRole('qa'))));
    expect(layout.role).toBe('qa');
    expect(matchesRole(layout)).toBe(true);
    const changed = toggleBlock(layout, 'health', false);
    expect(changed.role).toBe('qa');
    expect(matchesRole(changed)).toBe(false);
    expect(normalizeLayout({ mode: 'custom', order: [], hidden: [], role: 'chefe' }).role).toBeUndefined();
  });
});
