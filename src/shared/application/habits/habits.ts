import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest, ChatRequestDraft, RequestOrigin } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import type { SpendArea } from '../../domain/costs/spend-log';
import { monthAllowance } from '../../domain/costs/budget';
import { basicModel } from '../../domain/tasks/teams';
import { RECIPES_MAX, ranFor, recipeDrafts, recipeFrom, releaseForRecipe, stepsKey, withDid } from '../../domain/habits/recipes';
import type { Recipe } from '../../domain/habits/recipes';
import { PINS_MAX, livePins, pinByRules, pinTitle, readPinQuery } from '../../domain/habits/pins';
import type { Pin, PinQuery } from '../../domain/habits/pins';
import { teamGroupOf } from '../../domain/rituals/team-group';
import { makeRetro as buildRetro, readRetroAnswer, retroFacts, metricValue } from '../../domain/rituals/retro';
import { redactSecrets } from '../../kernel/redact';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { aiOf } from '../ai/ai';
import type { AssistInput, Services } from '../ports';

/**
 * "O Maestro aprende com você" e "Para o time" (0.50.0): as receitas, os
 * blocos fixados da conversa, a retrospectiva e os posts no grupo do time.
 * Nada aqui escreve fora do app: o que vai ao Azure ou ao Teams vira um pedido
 * esperando em "Para aprovar" (`chatRequests`), e aprovar é com a conversa
 * (`application/chat`), do mesmo jeito para tudo.
 */

export interface HabitsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type HabitsActions = Pick<
  MaestroApi,
  'saveRecipe' | 'removeRecipe' | 'snoozeRecipe' | 'runRecipe' | 'didThis' | 'pinQuestion' | 'unpin' | 'usedPin' | 'makeRetro' | 'saveRetroAgreement' | 'postToTeam'
>;

const AI_TIMEOUT_MS = 45_000;
const DAY = 86_400_000;
/** "Agora não" vale uma semana. */
const LATER_DAYS = 7;

export function habitsActions(host: HabitsHost): HabitsActions {
  const { read, write, services } = host;
  const now = (): string => host.context().now;
  const newId = (prefix: string): string => host.context().newId(prefix);

  /** Guarda os pedidos esperando o "Aprovar", todos juntos. */
  function queue(requests: ChatRequest[]): void {
    const snapshot = read();
    write({ ...snapshot, chatRequests: keptChatRequests([...requests, ...(snapshot.chatRequests ?? [])]) });
  }

  function request(draft: ChatRequestDraft, asked: string, extra: Partial<Pick<ChatRequest, 'origin' | 'batch' | 'releaseId' | 'tellsTaskId'>> = {}): ChatRequest {
    return { ...draft, id: globalThis.crypto.randomUUID(), at: now(), asked: asked.slice(0, 600), status: 'waiting', ...extra };
  }

  /** Um pedido curto ao Copilot da pessoa, contado nos créditos. `null` sem IA, sem orçamento ou sem resposta. */
  async function ask(input: AssistInput, area: SpendArea): Promise<unknown | null> {
    const snapshot = read();
    const ai = snapshot.features.ai ? aiOf(services, snapshot) : null;
    if (!ai?.service.assist || monthAllowance(snapshot, new Date(now()))?.over) return null;
    try {
      const answer = await ai.service.assist(input, AbortSignal.timeout(AI_TIMEOUT_MS));
      if (answer.credits > 0) {
        const latest = read();
        write(withOutsideSpend({ ...latest, aiUsage: { ...latest.aiUsage, used: latest.aiUsage.used + Math.ceil(answer.credits) } }, area, answer.credits, now()));
      }
      if (typeof answer.answer !== 'string') return answer.answer;
      try {
        return JSON.parse(answer.answer) as unknown;
      } catch {
        return null;
      }
    } catch {
      return null;
    }
  }

  function setSettings(change: (settings: Snapshot['settings']) => Snapshot['settings']): void {
    const snapshot = read();
    write({ ...snapshot, settings: change(snapshot.settings) });
  }

  return {
    /* ------------------------------------------------------------ receitas */

    async saveRecipe(input) {
      const snapshot = read();
      const recipes = snapshot.settings.recipes ?? [];
      const known = input.id ? recipes.find((recipe) => recipe.id === input.id) : undefined;
      if (!known && recipes.length >= RECIPES_MAX) throw new Error('recipes-full');
      const made = recipeFrom({ steps: input.steps }, { id: known?.id ?? newId('recipe'), name: input.name, at: known?.createdAt ?? now() });
      const recipe: Recipe = known?.ranFor ? { ...made, ranFor: known.ranFor } : made;
      if (!recipe.steps.some((step) => step.on)) throw new Error('recipe-empty');
      setSettings((settings) => ({
        ...settings,
        recipes: known ? recipes.map((each) => (each.id === known.id ? recipe : each)) : [...recipes, recipe],
        // Guardada, a mesma sugestão não volta.
        ...(settings.recipeLater?.key === stepsKey(input.steps) ? { recipeLater: undefined } : {}),
      }));
      return recipe;
    },

    async removeRecipe(id) {
      setSettings((settings) => ({ ...settings, recipes: (settings.recipes ?? []).filter((recipe) => recipe.id !== id) }));
    },

    async snoozeRecipe(key, how) {
      setSettings((settings) =>
        how === 'never'
          ? { ...settings, recipeNever: [key, ...(settings.recipeNever ?? []).filter((each) => each !== key)].slice(0, 30) }
          : { ...settings, recipeLater: { key, until: new Date(Date.parse(now()) + LATER_DAYS * DAY).toISOString() } },
      );
    },

    async runRecipe(recipeId, options = {}) {
      const snapshot = read();
      const recipe = (snapshot.settings.recipes ?? []).find((each) => each.id === recipeId);
      if (!recipe) throw new Error('recipe-gone');
      const release = options.releaseId ? (snapshot.releases ?? []).find((each) => each.id === options.releaseId) : releaseForRecipe(snapshot, recipe, new Date(now()));
      if (!release) return { created: 0, skipped: [] };
      const { drafts, skipped } = recipeDrafts(snapshot, recipe, release, options.cardImage ? { cardImage: options.cardImage } : {});
      const batch = { id: newId('lote'), name: recipe.name, releaseId: release.id };
      const asked = `${recipe.name} · ${release.name}`;
      queue(drafts.map((each) => request(each.draft, asked, { origin: each.origin, batch, releaseId: release.id, ...(each.tells ? { tellsTaskId: each.tells } : {}) })));
      const latest = read();
      write({ ...latest, settings: { ...latest.settings, recipes: (latest.settings.recipes ?? []).map((each) => (each.id === recipe.id ? ranFor(each, release.id) : each)) } });
      return { created: drafts.length, skipped, ...(drafts.length > 0 ? { batchId: batch.id } : {}) };
    },

    async didThis(step, releaseId) {
      const snapshot = read();
      if (!(snapshot.releases ?? []).some((release) => release.id === releaseId)) return;
      write({ ...snapshot, didLog: withDid(snapshot.didLog, { at: now(), step, releaseId }) });
    },

    /* ------------------------------------------------- blocos fixados (pins) */

    async pinQuestion(question, options = {}) {
      const asked = question.trim().slice(0, 300);
      const snapshot = read();
      const today = new Date(now());
      const pins = livePins(snapshot.settings.pins, today);
      const replacing = options.replace ? pins.find((pin) => pin.id === options.replace) : undefined;
      if (!replacing && pins.length >= PINS_MAX) return { ok: false, why: 'full' };
      let query: PinQuery | null = pinByRules(asked, snapshot);
      let by: Pin['by'] = 'rules';
      if (!query) {
        const raw = await ask({ kind: 'pin-query', question: redactSecrets(asked), systems: snapshot.systems.map((system) => system.name), model: basicModel(snapshot) }, 'chat');
        query = readPinQuery(raw, snapshot);
        by = 'ai';
      }
      if (!query) return { ok: false, why: 'not-understood' };
      const pin: Pin = { id: newId('pin'), question: asked, title: pinTitle(asked), query, by, createdAt: now(), usedAt: now() };
      const latest = read();
      const kept = livePins(latest.settings.pins, today).filter((each) => each.id !== replacing?.id);
      write({ ...latest, settings: { ...latest.settings, pins: [...kept, pin].slice(-PINS_MAX) } });
      return { ok: true, pin };
    },

    async unpin(id) {
      setSettings((settings) => {
        const pins = (settings.pins ?? []).filter((pin) => pin.id !== id);
        return { ...settings, pins };
      });
    },

    async usedPin(id) {
      const at = now();
      setSettings((settings) => ({ ...settings, pins: (settings.pins ?? []).map((pin) => (pin.id === id ? { ...pin, usedAt: at } : pin)) }));
    },

    /* ------------------------------------------------------ retrospectiva */

    async makeRetro(days, options = {}) {
      const snapshot = read();
      const span = Math.min(Math.max(Math.round(days) || 14, 1), 62);
      let retro = buildRetro(snapshot, new Date(now()), span);
      if (options.ai) {
        const raw = await ask({ kind: 'retro', facts: retroFacts(retro).map((fact) => redactSecrets(fact)), model: basicModel(snapshot) }, 'people');
        const questions = readRetroAnswer(raw);
        if (questions) retro = { ...retro, questions, by: 'ai' };
      }
      const latest = read();
      write({ ...latest, retro: { ...latest.retro, last: retro } });
      return retro;
    },

    async saveRetroAgreement({ text, metric }) {
      const snapshot = read();
      const said = text.trim().slice(0, 200);
      const last = snapshot.retro?.last;
      if (!said || !last) return;
      write({ ...snapshot, retro: { ...snapshot.retro, agreement: { text: said, metric, value: metricValue(last.numbers, metric), at: now() } } });
    },

    /* -------------------------------------------------- grupo do time */

    async postToTeam({ origin, text, image, releaseId }) {
      const snapshot = read();
      const group = teamGroupOf(snapshot.variables);
      if (!group) throw new Error('no-team-group');
      const draft: ChatRequestDraft = { kind: 'teams-post', to: group.chatName, chatId: group.chatId, text: text.trim().slice(0, 8000), ...(image ? { image } : {}) };
      const made = request(draft, origin satisfies RequestOrigin, { origin, ...(releaseId ? { releaseId } : {}) });
      queue([made]);
      return made;
    },
  };
}
