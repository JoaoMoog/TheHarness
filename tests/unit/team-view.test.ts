import { describe, expect, it } from 'vitest';
import { cardRefs, referencedCards } from '@shared/domain/delivery/team';
import type { TeamActivity, TeamBranch, TeamCard } from '@shared/domain/delivery/team';
import { frontOf, inTeam, personKey, pulseOf, readRoster, setInTeam, setOnlyChosen, teamFeatures, teamMembers, teamOnly } from '@shared/domain/delivery/team-view';
import { teamDaily } from '@shared/domain/rituals/team-daily';
import { sampleTeam } from '@shared/adapters/sample/team';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { teamActions } from '@shared/application/delivery/team';
import type { Snapshot } from '@shared/contracts/api';

const NOW = new Date(2026, 11, 16, 15, 0);
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const branch = (over: Partial<TeamBranch>): TeamBranch => ({
  id: `api:${over.branch ?? 'b'}`,
  repositoryId: 'api',
  repository: 'api',
  project: 'P',
  branch: 'b',
  author: 'Ana Ribeiro',
  authorEmail: 'ana@empresa.com',
  lastCommitAt: ago(30),
  lastCommit: 'commit',
  commit: 'c',
  ahead: 1,
  files: [],
  reached: [],
  ...over,
});

const card = (over: Partial<TeamCard> & { id: number }): TeamCard => ({
  project: 'P',
  type: 'User Story',
  title: `Card ${over.id}`,
  state: 'Active',
  category: 'in-progress',
  url: `u/${over.id}`,
  changedAt: ago(60),
  path: [
    { id: 1, type: 'Epic', title: 'Épico', url: 'u/1' },
    { id: 2, type: 'Feature', title: 'PIX no portal', url: 'u/2' },
  ],
  ...over,
});

const team = (branches: TeamBranch[], cards: TeamCard[]): TeamActivity => ({ checkedAt: ago(1), days: 14, branches, problems: [], cards });

describe('os cards que uma branch cita', () => {
  it('acha o número no nome da branch, no commit (#, AB#, "card") e não confunde versões', () => {
    expect(cardRefs('feature/4533-juros-boleto')).toEqual([4533]);
    expect(cardRefs('4533_juros')).toEqual([4533]);
    expect(cardRefs('Corrige o cálculo AB#4529')).toEqual([4529]);
    expect(cardRefs('ver card 812 antes')).toEqual([812]);
    expect(cardRefs('release/v1.2.3', 'Atualiza para 2.0', 'chore/atualiza-pacotes')).toEqual([]);
    expect(referencedCards([branch({ branch: 'feature/10-x', lastCommit: '#4540' }), branch({ branch: 'bugfix/4540-y' })])).toEqual([4540]);
  });
});

describe('a visão do líder', () => {
  it('junta branches e cards da mesma pessoa pelo e-mail e agrupa pela Feature', () => {
    const members = teamMembers(
      team(
        [branch({ branch: 'feature/4533-juros', reached: ['dev', 'hml'] }), branch({ branch: 'chore/pacotes', lastCommit: 'Atualiza pacotes', lastCommitAt: ago(3 * 24 * 60) })],
        [card({ id: 4533, assignedTo: 'Ana Ribeiro', assignedToEmail: 'ANA@empresa.com' }), card({ id: 4534, assignedTo: 'Ana Ribeiro', assignedToEmail: 'ana@empresa.com', path: [] })],
      ),
      NOW,
    );
    expect(members).toHaveLength(1);
    const ana = members[0]!;
    expect(ana.key).toBe('ana@empresa.com');
    expect(ana.pulse).toBe('now');
    expect(ana.fronts.map((front) => front.feature?.title ?? 'sem')).toEqual(['PIX no portal', 'sem']);
    expect(ana.fronts[0]!.works[0]).toMatchObject({ reach: 'homolog', title: 'Card 4533' });
    expect(ana.loose.map((work) => work.title)).toEqual(['Atualiza pacotes']);
    expect(ana.counts).toMatchObject({ cards: 2, inHomolog: 1, loose: 1 });
  });

  it('sem e-mail, junta pelo nome sem acento; o card citado pela branch vai para quem fez o commit', () => {
    const members = teamMembers(
      team([branch({ author: 'Joao Silva', authorEmail: undefined, branch: 'feature/770-x', lastCommit: 'x' })], [card({ id: 770, assignedTo: 'João  Silva' }), card({ id: 78, assignedTo: 'Carla' })]),
      NOW,
    );
    expect(members.map((member) => member.name)).toEqual(['Joao Silva', 'Carla']);
    expect(members[0]!.fronts[0]!.works[0]!.branches).toHaveLength(1);
  });

  it('a Feature de um card: ele mesmo, a Feature de cima, o Épico, ou o pai que não é Task', () => {
    expect(frontOf(card({ id: 9, type: 'Feature', path: [] }))?.id).toBe(9);
    expect(frontOf(card({ id: 9 }))?.title).toBe('PIX no portal');
    expect(frontOf(card({ id: 9, path: [{ id: 1, type: 'Épico', title: 'E', url: '' }] }))?.title).toBe('E');
    expect(frontOf(card({ id: 9, type: 'Task', path: [{ id: 5, type: 'User Story', title: 'História', url: '' }] }))?.title).toBe('História');
    expect(frontOf(card({ id: 9, path: [] }))).toBeUndefined();
  });

  it('o pulso: agora (até 2 h), hoje, nesta semana, parado', () => {
    expect(pulseOf(ago(90), NOW)).toBe('now');
    expect(pulseOf(ago(5 * 60), NOW)).toBe('today');
    expect(pulseOf(ago(2 * 24 * 60), NOW)).toBe('week');
    expect(pulseOf(ago(10 * 24 * 60), NOW)).toBe('quiet');
    expect(pulseOf('', NOW)).toBe('quiet');
  });

  it('por Feature: quem está em cada uma, a com mais gente primeiro', () => {
    const members = teamMembers(sampleTeam(NOW, buildSampleSnapshot(NOW).repositories), NOW);
    const features = teamFeatures(teamOnly(members));
    expect(features[0]!.feature?.title).toBe('PIX no portal');
    expect(features[0]!.people.map((each) => each.member.name).sort()).toEqual(['Bruno Teixeira', 'Marina Duarte', 'Rafael Nunes']);
    // Você nunca entra no resumo do líder.
    expect(teamOnly(members).some((member) => member.mine)).toBe(false);
  });
});

describe('quem é do time', () => {
  it('tirar, pôr de volta e "só quem eu marcar"', () => {
    const ana = personKey('Ana', 'Ana@x.com');
    const bia = personKey('Bia Sá');
    expect(bia).toBe('nome:bia sa');
    let roster = setInTeam(undefined, ana, false);
    expect(inTeam(roster, ana)).toBe(false);
    expect(inTeam(roster, bia)).toBe(true);
    roster = setInTeam(roster, ana, true);
    expect(inTeam(roster, ana)).toBe(true);
    roster = setOnlyChosen(roster, true, [ana]);
    expect(inTeam(roster, ana)).toBe(true);
    expect(inTeam(roster, 'novo@x.com')).toBe(false);
    expect(readRoster(JSON.parse(JSON.stringify(roster)))).toEqual(roster);
    expect(readRoster({ out: [], chosen: [] })).toBeUndefined();
    expect(readRoster({ out: [1, ' X@Y.com '] })).toEqual({ out: ['x@y.com'] });
  });

  it('quem saiu do time some do resumo e da daily', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const roster = setInTeam(undefined, 'ana.ribeiro@empresa.com.br', false);
    const members = teamOnly(teamMembers(snapshot.team, NOW, { roster }));
    expect(members.map((member) => member.name)).not.toContain('Ana Ribeiro');
    const daily = teamDaily({ ...snapshot, settings: { ...snapshot.settings, teamRoster: roster } }, NOW, 'Eu');
    expect(daily.map((person) => person.name)).not.toContain('Ana Ribeiro');
  });
});

describe('a leitura do time traz os cards', () => {
  it('pede ao Azure os cards em andamento e os que as branches citam', async () => {
    const base = buildSampleSnapshot(NOW);
    let snapshot: Snapshot = { ...base, team: undefined, variables: [...base.variables.filter((each) => each.name !== 'AZURE_DEVOPS_ORG'), { name: 'AZURE_DEVOPS_ORG', value: 'https://dev.azure.com/empresa' } as Snapshot['variables'][number]] };
    const services = createFakeServices({ delayMs: 0, projects: () => base.azureProjects });
    const asked: number[][] = [];
    const original = services.azure!.teamWorkCards!;
    services.azure!.teamWorkCards = async (org, projects, input) => {
      asked.push(input.ids);
      return original(org, projects, input);
    };
    const actions = teamActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => ({ now: NOW.toISOString() }) as never, services });
    await actions.tick(true);
    expect(asked[0]).toEqual(expect.arrayContaining([4533, 4540, 4529, 4537]));
    expect(snapshot.team?.cards?.map((each) => each.id)).toContain(4544);
  });
});
