import { describe, expect, it } from 'vitest';
import { BLOCK_COLUMN, ROOM_BLOCKS, normalizeLayout, toggleBlock, visibleBlocks } from '../../src/shared/domain/control/layout';
import { ROOM_ROLES, layoutForRole, matchesRole, roleBlocks } from '../../src/shared/domain/control/roles';

describe('Dashboard por papel', () => {
  it('o dev fica com o Dashboard Completa', () => {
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

  it('só há dois perfis: Analista (vê tudo) e Líder (vê o time; o custo da AWS saiu do Dashboard na 0.124.0)', () => {
    expect(ROOM_ROLES).toEqual(['dev', 'lead']);
    expect(roleBlocks('lead')).toEqual(expect.arrayContaining(['team', 'needsMe']));
    expect(layoutForRole('dev').mode).toBe('complete');
  });

  it('blocos que não existem nesta versão são pulados', () => {
    for (const role of ROOM_ROLES) expect(roleBlocks(role).every((block) => (ROOM_BLOCKS as readonly string[]).includes(block))).toBe(true);
  });

  it('o papel é guardado e lido de volta, e mexer num bloco diz "ajustada"', () => {
    const layout = normalizeLayout(JSON.parse(JSON.stringify(layoutForRole('lead'))));
    expect(layout.role).toBe('lead');
    expect(matchesRole(layout)).toBe(true);
    const changed = toggleBlock(layout, 'team', false);
    expect(changed.role).toBe('lead');
    expect(matchesRole(changed)).toBe(false);
    expect(normalizeLayout({ mode: 'custom', order: [], hidden: [], role: 'chefe' }).role).toBeUndefined();
    // QA e PO saíram: a Sala guardada fica, só sem o nome do perfil.
    expect(normalizeLayout({ mode: 'custom', order: [], hidden: [], role: 'qa' }).role).toBeUndefined();
  });
});
