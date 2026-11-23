import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { dayAndTime, dayLabel, dueInfo, longDate, timeAgo, toDateTimeInputValue } from '@shared/format/dates';
import { HOME, hashFor, parseHash, sectionOf } from '@shared/routes';
import type { Route } from '@shared/routes';

/** Wednesday, 25 November 2026, 09:30 local time. */
const NOW = new Date(2026, 10, 25, 9, 30);
const at = (dayOffset: number, hour: number, minute = 0): Date => new Date(2026, 10, 25 + dayOffset, hour, minute);

describe('places and their addresses', () => {
  const routes: Route[] = [
    { screen: 'overview' },
    { screen: 'tasks' },
    { screen: 'task', ref: '4521' },
    { screen: 'task', ref: 't-k3x9' },
    { screen: 'inbox' },
    { screen: 'promotions' },
    { screen: 'pipelines' },
    { screen: 'pipelines', pipelineId: 'portal-api' },
    { screen: 'agents' },
    { screen: 'connections' },
    { screen: 'settings' },
  ];

  it('reads back every address it writes', () => {
    for (const route of routes) expect(parseHash(hashFor(route))).toEqual(route);
  });

  it('writes plain names: letters, digits and hyphens only', () => {
    for (const route of routes) expect(hashFor(route)).toMatch(/^#[a-z0-9-]+$/);
  });

  it('avoids the names the prototype host keeps for itself', () => {
    const reserved = /^#(settings|sidebar|customize|upgrade|downloads|comment-.*)$/;
    for (const route of routes) expect(hashFor(route)).not.toMatch(reserved);
  });

  it('falls back to a sensible place for an address it does not know', () => {
    expect(parseHash('')).toEqual(HOME);
    expect(parseHash('#nao-existe')).toEqual(HOME);
    expect(parseHash('#tarefa-')).toEqual({ screen: 'tasks' });
    expect(parseHash('#tarefa-Não!')).toEqual({ screen: 'tasks' });
    expect(parseHash('#pipeline-')).toEqual({ screen: 'pipelines' });
  });

  it('files a task under the tasks section', () => {
    expect(sectionOf({ screen: 'task', ref: '1' })).toBe('tasks');
    expect(sectionOf({ screen: 'agents' })).toBe('agents');
  });
});

describe('dates the way people say them', () => {
  it('names nearby days and falls back to the date', () => {
    expect(dayLabel(at(0, 23), NOW)).toBe('hoje');
    expect(dayLabel(at(1, 0, 5), NOW)).toBe('amanhã');
    expect(dayLabel(at(-1, 8), NOW)).toBe('ontem');
    expect(dayLabel(at(2, 10), NOW)).toBe('sexta');
    expect(dayLabel(at(3, 10), NOW)).toBe('sábado');
    expect(dayLabel(at(-4, 10), NOW)).toBe('há 4 dias');
    expect(dayLabel(at(10, 10), NOW)).toBe('05/12');
  });

  it('joins day and time', () => {
    expect(dayAndTime(at(0, 14).toISOString(), NOW)).toBe('Hoje 14:00');
    expect(dayAndTime(at(2, 10).toISOString(), NOW)).toBe('Sexta 10:00');
  });

  it('says how long ago something happened', () => {
    expect(timeAgo(at(0, 9, 30).toISOString(), NOW)).toBe('agora');
    expect(timeAgo(at(0, 8, 50).toISOString(), NOW)).toBe('há 40 min');
    expect(timeAgo(at(0, 7, 0).toISOString(), NOW)).toBe('há 2 h');
    expect(timeAgo(at(-1, 16, 40).toISOString(), NOW)).toBe('ontem 16:40');
    expect(timeAgo(at(-3, 12).toISOString(), NOW)).toBe('há 3 dias');
    expect(timeAgo(at(-30, 12).toISOString(), NOW)).toBe('26/10');
  });

  it('grades a due date by how close it is', () => {
    expect(dueInfo('2026-11-24', NOW)).toMatchObject({ days: -1, tone: 'danger' });
    expect(dueInfo('2026-11-25', NOW)).toMatchObject({ days: 0, tone: 'warning', day: 'hoje' });
    expect(dueInfo('2026-11-26', NOW)).toMatchObject({ days: 1, tone: 'warning', day: 'amanhã' });
    expect(dueInfo('2026-11-27', NOW)).toMatchObject({ days: 2, tone: 'neutral', day: 'sexta' });
  });

  it('writes the long date and the form value', () => {
    expect(longDate(NOW)).toBe('Quarta-feira, 25 de novembro');
    expect(toDateTimeInputValue(at(1, 10))).toBe('2026-11-26T10:00');
  });
});

describe('theme colours', () => {
  const css = readFileSync(fileURLToPath(new URL('../../src/renderer/src/styles/app.css', import.meta.url)), 'utf8');

  /** The `--name: value` pairs declared inside the block that follows `selector`. */
  function declarations(selector: string): Record<string, string> {
    const start = css.indexOf(selector);
    expect(start, `selector ${selector} not found`).toBeGreaterThan(-1);
    const open = css.indexOf('{', start);
    const body = css.slice(open + 1, css.indexOf('}', open));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+|color-scheme):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]));
  }

  const light = declarations(':root {');
  const followsSystem = declarations(":root:not([data-theme='light'])");
  const chosenDark = declarations(":root[data-theme='dark']");

  it('keeps the two dark blocks identical', () => {
    expect(followsSystem).toEqual(chosenDark);
    expect(chosenDark['color-scheme']).toBe('dark');
  });

  it('defines every dark colour in the light theme first', () => {
    for (const name of Object.keys(chosenDark)) expect(light, `${name} has no light value`).toHaveProperty(name);
  });
});
