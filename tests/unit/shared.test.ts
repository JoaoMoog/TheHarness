import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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
    // Late is something to deal with, not an alarm: the same amber, and the day it was.
    expect(dueInfo('2026-11-24', NOW)).toMatchObject({ days: -1, tone: 'warning', day: 'ontem' });
    expect(dueInfo('2026-11-23', NOW)).toMatchObject({ days: -2, day: 'segunda' });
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

  /** Relative luminance of `#rrggbb`, as WCAG defines it. */
  function luminance(hex: string): number {
    const channel = (at: number): number => {
      const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  }

  function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (light + 0.05) / (dark + 0.05);
  }

  /** Text on its backgrounds needs 4.5:1; borders of fields and the focus ring need 3:1. */
  const TEXT: Array<[string, string]> = [
    ['--foreground', '--background'],
    ['--foreground', '--card'],
    ['--foreground', '--muted'],
    ['--foreground', '--accent'],
    ['--card-foreground', '--card'],
    ['--popover-foreground', '--popover'],
    ['--muted-foreground', '--background'],
    ['--muted-foreground', '--card'],
    ['--muted-foreground', '--muted'],
    ['--muted-foreground', '--accent'],
    ['--primary-foreground', '--primary'],
    ['--primary-foreground', '--primary-hover'],
    ['--primary', '--card'],
    ['--primary', '--background'],
    ['--accent-foreground', '--accent'],
    ['--secondary-foreground', '--secondary'],
    ['--destructive-foreground', '--destructive'],
    ['--destructive', '--card'],
    ['--destructive', '--destructive-soft'],
    ['--success', '--card'],
    ['--success', '--success-soft'],
    ['--warning', '--card'],
    ['--warning', '--warning-soft'],
    ['--foreground', '--success-soft'],
    ['--foreground', '--warning-soft'],
    ['--foreground', '--destructive-soft'],
    ['--sidebar-foreground', '--sidebar'],
    ['--sidebar-accent-foreground', '--sidebar-accent'],
    ['--sidebar-primary-foreground', '--sidebar-primary'],
  ];
  const UI: Array<[string, string]> = [
    ['--input', '--card'],
    ['--input', '--background'],
    ['--input', '--muted'],
    ['--ring', '--background'],
    ['--ring', '--card'],
    ['--ring', '--popover'],
    ['--primary', '--background'],
    ['--primary', '--accent'],
    ['--sidebar-primary', '--sidebar-accent'],
  ];

  for (const [theme, values] of [
    ['light', light],
    ['dark', chosenDark],
  ] as const) {
    it(`reads well in the ${theme} theme (WCAG AA)`, () => {
      const failing: string[] = [];
      for (const [pairs, minimum] of [
        [TEXT, 4.5],
        [UI, 3],
      ] as const) {
        for (const [front, back] of pairs) {
          const ratio = contrast(values[front]!, values[back]!);
          if (!(ratio >= minimum)) failing.push(`${front} on ${back}: ${ratio.toFixed(2)} (needs ${minimum})`);
        }
      }
      expect(failing).toEqual([]);
    });
  }

  it('paints the desktop window in the page background while it loads', () => {
    const main = readFileSync(fileURLToPath(new URL('../../src/main/index.ts', import.meta.url)), 'utf8');
    const [, dark, lightColour] = /shouldUseDarkColors \? '(#[0-9a-fA-F]{6})' : '(#[0-9a-fA-F]{6})'/.exec(main) ?? [];
    expect(dark?.toLowerCase()).toBe(chosenDark['--background']);
    expect(lightColour?.toLowerCase()).toBe(light['--background']);
  });

  it('uses only colours the theme defines', () => {
    // Every other colour utility, `text-white` included, produces no CSS at all: the theme starts from nothing.
    const defined = new Set([...css.matchAll(/--color-([\w-]+):/g)].map((match) => match[1]!));
    for (const keyword of ['transparent', 'current', 'inherit']) defined.add(keyword);
    const ARBITRARY = String.raw`\[.*\]`;
    const notColour: Record<string, RegExp> = {
      text: new RegExp(`^(xs|sm|base|lg|[2-9]?xl|caption|title|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|${ARBITRARY})$`),
      bg: new RegExp(`^(none|fixed|local|scroll|cover|contain|auto|center|top|bottom|left|right|repeat|no-repeat|repeat-[xy]|clip-.*|origin-.*|blend-.*|linear-.*|radial|conic|${ARBITRARY})$`),
      border: new RegExp(`^(\\d+|[xytblrse]|[xytblrse]-\\d+|solid|dashed|dotted|double|hidden|none|collapse|separate|spacing.*|${ARBITRARY})$`),
      ring: new RegExp(`^(\\d+|inset|offset-.*|${ARBITRARY})$`),
      outline: new RegExp(`^(none|hidden|dashed|dotted|double|solid|\\d+|offset-.*|${ARBITRARY})$`),
      divide: /^(x|y|[xy]-\d+|[xy]-reverse|solid|dashed|dotted|double|none)$/,
      fill: new RegExp(`^(none|\\d+(\\.\\d+)?|${ARBITRARY})$`),
      stroke: new RegExp(`^(none|\\d+(\\.\\d+)?|${ARBITRARY})$`),
      accent: /^(auto)$/,
      caret: /^(auto)$/,
      decoration: new RegExp(`^(solid|double|dotted|dashed|wavy|\\d+|auto|from-font|clone|slice|${ARBITRARY})$`),
      shadow: new RegExp(`^(xs|sm|md|lg|xl|2xl|none|inner|overlay|${ARBITRARY})$`),
    };
    const utility = /(?<![\w-])(text|bg|border(?:-[xytblrse])?|ring|outline|divide|fill|stroke|accent|caret|decoration|shadow)-([\w-]+(?:\[[^\]\s]*\])?|\[[^\]\s]*\])(?:\/[\w.[\]]+)?(?![\w-])/g;
    const root = fileURLToPath(new URL('../../src/renderer/src', import.meta.url));
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(tsx|ts)$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name));
    const unknown: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const [whole, prefix, value] of text.matchAll(utility)) {
        const kind = prefix!.startsWith('border') ? 'border' : prefix!;
        const suffix = prefix!.startsWith('border-') ? `${prefix!.slice(7)}-${value}` : value!;
        if (notColour[kind]!.test(suffix) || notColour[kind]!.test(value!)) continue;
        if (!defined.has(value!)) unknown.push(`${file.slice(root.length + 1)}: ${whole}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
