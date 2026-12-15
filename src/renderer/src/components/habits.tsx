import { BookmarkPlus, ChefHat, ExternalLink, Pencil, Pin as PinIcon, PinOff, Play, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { RECIPE_STEPS, recipeSuggestion, releaseForRecipe, stepsKey, stepsOn } from '@shared/domain/habits/recipes';
import type { Recipe, RecipeStepKind } from '@shared/domain/habits/recipes';
import { PIN_SHOWN, evaluatePin, livePins } from '@shared/domain/habits/pins';
import type { Pin, PinItem } from '@shared/domain/habits/pins';
import { cardReleases, deliveryCard } from '@shared/domain/rituals/delivery-card';
import type { ChatCardRef } from '@shared/domain/chat/model';
import { taskRoute } from '@shared/contracts/routes';
import { Button, CancelButton, Field, Modal, Panel, Pill, TextInput, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { drawDeliveryCard } from '@/components/rituals';
import { t } from '@/textos';

/**
 * "O Maestro aprende com você" (0.50.0): as receitas (o que a pessoa repete
 * depois das Subidas vira um lote em "Para aprovar") e os blocos fixados da
 * conversa na Sala. As regras moram em `domain/habits`.
 */

const h = t.habits;

/* ------------------------------------------------------------- receitas */

/** Os passos com a caixa de marcar: o que a receita faz, em linguagem simples. */
function StepPicker({ steps, onChange }: { steps: RecipeStepKind[]; onChange: (steps: RecipeStepKind[]) => void }): ReactNode {
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-sm font-semibold">{h.recipes.steps}</legend>
      {RECIPE_STEPS.map((step) => (
        <label key={step} htmlFor={`${id}-${step}`} className="flex items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted/60">
          <Checkbox
            id={`${id}-${step}`}
            className="mt-0.5"
            checked={steps.includes(step)}
            onCheckedChange={(checked) => onChange(checked === true ? RECIPE_STEPS.filter((each) => each === step || steps.includes(each)) : steps.filter((each) => each !== step))}
          />
          <span className="min-w-0 flex-1 text-sm">{h.recipes.step[step]}</span>
          <Pill tone="neutral">{h.recipes.stepWhere[step]}</Pill>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * A receita: quando vem da sugestão ("Você fez isso 4 vezes"), guardar, agora
 * não ou nunca; quando já existe, mudar o nome e os passos, rodar ou apagar.
 */
export function RecipeDialog({ recipeId }: { recipeId?: string }): ReactNode {
  const { api, snapshot, now, close, notify, open } = useApp();
  const known = recipeId ? (snapshot.settings.recipes ?? []).find((recipe) => recipe.id === recipeId) : undefined;
  const suggestion = useMemo(() => (known ? null : recipeSuggestion(snapshot, now)), [known, snapshot, now]);
  const [steps, setSteps] = useState<RecipeStepKind[]>(known ? stepsOn(known) : (suggestion?.steps ?? []));
  const [name, setName] = useState(known?.name ?? h.recipes.defaultName);
  const [busy, setBusy] = useState<string | null>(null);
  const nameId = useId();
  const release = known ? releaseForRecipe(snapshot, known, now) : undefined;

  async function act(which: string, work: () => Promise<unknown>, done?: string): Promise<void> {
    setBusy(which);
    try {
      await work();
      if (done) notify(done);
      close();
    } catch (error) {
      notify(error instanceof Error && error.message === 'recipes-full' ? h.recipes.maxReached : t.control.approvals.failed);
    } finally {
      setBusy(null);
    }
  }

  if (!known && !suggestion) {
    return (
      <Modal title={h.recipes.title} onClose={close}>
        <p className="text-sm text-muted-foreground">{h.recipes.empty}</p>
      </Modal>
    );
  }

  return (
    <Modal
      title={known ? known.name : h.recipes.suggestTitle(suggestion!.times)}
      onClose={close}
      kind="agent"
      footer={
        known ? (
          <>
            <Button variant="ghost" className="mr-auto" busy={busy === 'remove'} icon={<Trash2 aria-hidden className="size-4" />} onClick={() => void act('remove', () => api.removeRecipe(known.id), h.recipes.removed)}>
              {h.recipes.remove}
            </Button>
            <CancelButton />
            <Button variant={release ? 'secondary' : 'primary'} busy={busy === 'save'} disabled={steps.length === 0 || !name.trim()} onClick={() => void act('save', () => api.saveRecipe({ id: known.id, name, steps }), h.recipes.saved)}>
              {h.recipes.save}
            </Button>
            {release ? <RunRecipeButton recipe={known} onDone={() => close()} /> : null}
          </>
        ) : (
          <>
            <Button variant="ghost" className="mr-auto" busy={busy === 'never'} onClick={() => void act('never', () => api.snoozeRecipe(suggestion!.key, 'never'), h.recipes.neverDone)}>
              {h.recipes.never}
            </Button>
            <Button busy={busy === 'later'} onClick={() => void act('later', () => api.snoozeRecipe(suggestion!.key, 'later'), h.recipes.laterDone)}>
              {h.recipes.later}
            </Button>
            <Button variant="primary" busy={busy === 'save'} disabled={steps.length === 0 || !name.trim()} data-autofocus onClick={() => void act('save', () => api.saveRecipe({ name, steps }), h.recipes.saved)}>
              {h.recipes.save}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4" data-recipe>
        <p className="text-sm text-muted-foreground">{h.recipes.intro}</p>
        <StepPicker steps={steps} onChange={setSteps} />
        <Field label={h.recipes.nameLabel} htmlFor={nameId}>
          <TextInput id={nameId} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </Field>
        <p className="text-caption text-muted-foreground">{h.recipes.suggestBatch(name.trim() || h.recipes.defaultName)}</p>
        {known && release ? <p className="text-caption text-muted-foreground">{h.recipes.runFor(release.name)}</p> : null}
        {!known ? null : (
          <Button size="sm" variant="ghost" className="self-start" icon={<ExternalLink aria-hidden className="size-4" />} onClick={() => open({ kind: 'alerts', tab: 'approve' })}>
            {h.recipes.seeBatch}
          </Button>
        )}
      </div>
    </Modal>
  );
}

/**
 * "Rodar a receita": junta os pedidos para a Subida mais nova no ar e manda
 * para "Para aprovar". O cartão de entrega, quando é um passo, vai com a
 * imagem desenhada aqui.
 */
export function RunRecipeButton({ recipe, onDone, big = true }: { recipe: Recipe; onDone?: () => void; big?: boolean }): ReactNode {
  const { api, snapshot, now, notify, open } = useApp();
  const [busy, setBusy] = useState(false);
  const release = releaseForRecipe(snapshot, recipe, now);
  if (!release) return null;
  async function run(): Promise<void> {
    if (!release) return;
    setBusy(true);
    try {
      const wantsCard = stepsOn(recipe).includes('delivery-card') && cardReleases(snapshot, now).some((each) => each.id === release.id);
      const cardImage = wantsCard ? drawDeliveryCard(deliveryCard(snapshot, release))?.base64 : undefined;
      const result = await api.runRecipe(recipe.id, { releaseId: release.id, ...(cardImage ? { cardImage } : {}) });
      const skipped = result.skipped.map((each) => h.recipes.skipped(each));
      notify([result.created > 0 ? h.recipes.ran(result.created) : h.recipes.ranNothing, ...skipped].join(' '));
      onDone?.();
      if (result.created > 0) open({ kind: 'alerts', tab: 'approve' });
    } catch {
      notify(t.control.approvals.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button size={big ? undefined : 'sm'} variant={big ? 'primary' : undefined} busy={busy} icon={<Play aria-hidden className="size-4" />} aria-label={`${h.recipes.run(recipe.name)} · ${release.name}`} onClick={() => void run()}>
      {h.recipes.run(recipe.name)}
    </Button>
  );
}

/** Em Ajustes: as receitas guardadas, com os passos, quando rodou e os botões. */
export function RecipesPanel(): ReactNode {
  const { snapshot, now, open } = useApp();
  const recipes = snapshot.settings.recipes ?? [];
  const suggestion = useMemo(() => recipeSuggestion(snapshot, now), [snapshot, now]);
  return (
    <Panel aria-labelledby="recipes-title" className="max-w-3xl gap-3 px-5 py-4">
      <h2 id="recipes-title" className="flex items-center gap-2 font-heading text-base font-semibold">
        <ChefHat aria-hidden className="size-4" />
        {h.recipes.title}
      </h2>
      <p className="text-sm text-muted-foreground">{h.recipes.intro}</p>
      {suggestion ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-kind-agent/50 bg-kind-agent/5 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm">{h.recipes.suggestTitle(suggestion.times)}</span>
          <Button size="sm" variant="primary" icon={<BookmarkPlus aria-hidden className="size-4" />} onClick={() => open({ kind: 'recipe' })}>
            {h.recipes.save}
          </Button>
        </div>
      ) : null}
      {recipes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">{h.recipes.empty}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label={h.recipes.title}>
          {recipes.map((recipe) => {
            const lastRelease = recipe.ranFor?.[0] ? (snapshot.releases ?? []).find((each) => each.id === recipe.ranFor![0]) : undefined;
            return (
              <li key={recipe.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                  <span className="text-sm font-medium">{recipe.name}</span>
                  <span className="text-caption text-muted-foreground">{stepsOn(recipe).map((step) => h.recipes.step[step]).join(' · ')}</span>
                  <span className="text-caption text-muted-foreground">{lastRelease ? h.recipes.lastRan(lastRelease.name) : h.recipes.neverRan}</span>
                </span>
                <span className="flex shrink-0 flex-wrap gap-1.5">
                  <RunRecipeButton recipe={recipe} big={false} />
                  <Button size="sm" variant="ghost" icon={<Pencil aria-hidden className="size-4" />} aria-label={`${h.recipes.rename}: ${recipe.name}`} onClick={() => open({ kind: 'recipe', recipeId: recipe.id })}>
                    {h.recipes.rename}
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** A chave da sugestão de agora, para o "Agora" (ou nada). */
export const suggestionKey = (steps: readonly RecipeStepKind[]): string => stepsKey(steps);

/* ------------------------------------------------- blocos fixados (pins) */

/** "Fixar na Sala", embaixo de uma resposta da conversa. */
export function PinButton({ question }: { question: string }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const [done, setDone] = useState(false);
  const pins = livePins(snapshot.settings.pins, now);
  const already = pins.some((pin) => pin.question.trim().toLowerCase() === question.trim().toLowerCase());

  async function pin(replace?: string): Promise<void> {
    setBusy(true);
    try {
      const result = await api.pinQuestion(question, replace ? { replace } : {});
      if (result.ok) {
        setDone(true);
        setFull(false);
        notify(h.pins.pinnedToast(result.pin.title));
      } else if (result.why === 'full') setFull(true);
      else notify(h.pins.notUnderstood);
    } catch {
      notify(t.control.approvals.failed);
    } finally {
      setBusy(false);
    }
  }

  if (done || already) {
    return (
      <span className="inline-flex items-center gap-1 text-caption text-muted-foreground" data-pinned>
        <PinIcon aria-hidden className="size-3.5" />
        {h.pins.pinned}
      </span>
    );
  }
  return (
    <span className="flex flex-col gap-1.5">
      <Button size="sm" variant="ghost" busy={busy} icon={<PinIcon aria-hidden className="size-4" />} onClick={() => void pin()} data-pin-button>
        {busy ? h.pins.understanding : h.pins.pin}
      </Button>
      {full ? (
        <span role="group" aria-label={h.pins.full} className="flex flex-col gap-1 rounded-md border border-border bg-muted/50 p-2">
          <span className="text-caption">{h.pins.full}</span>
          {pins.map((each) => (
            <Button key={each.id} size="sm" variant="secondary" disabled={busy} onClick={() => void pin(each.id)}>
              {h.pins.replace(each.title)}
            </Button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

function refHref(ref: ChatCardRef | undefined, snapshot: ReturnType<typeof useApp>['snapshot']): (() => void) | null {
  if (!ref) return null;
  if (ref.kind === 'task') {
    const task = snapshot.tasks.find((each) => each.id === ref.taskId);
    return task ? () => navigate(taskRoute(task)) : null;
  }
  return null;
}

function PinnedBlock({ pin }: { pin: Pin }): ReactNode {
  const { api, snapshot, now, notify, open } = useApp();
  const items = useMemo(() => evaluatePin(snapshot, pin.query, now), [snapshot, pin.query, now]);
  const [all, setAll] = useState(false);
  const id = useId();
  const shown = all ? items : items.slice(0, PIN_SHOWN);

  function use(item: PinItem): void {
    void api.usedPin(pin.id);
    const go = refHref(item.ref, snapshot);
    if (go) go();
    else if (item.url) window.open(item.url, '_blank', 'noreferrer');
    else if (item.ref?.kind === 'incident') open({ kind: 'incident', incidentId: item.ref.incidentId });
    else if (item.ref?.kind === 'release') open({ kind: 'peek', target: { kind: 'release', releaseId: item.ref.releaseId } });
    else if (item.ref?.kind === 'pipeline' && item.ref.runId) open({ kind: 'peek', target: { kind: 'run', pipelineId: item.ref.pipelineId, runId: item.ref.runId } });
  }

  return (
    <Panel aria-labelledby={id} className="gap-0 py-0" data-pinned-block={pin.query.source}>
      <header className="flex items-start gap-2 px-4 pt-3 pb-2">
        <PinIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <h2 id={id} className="text-sm font-semibold break-words">
            {pin.title}
          </h2>
          <span className="text-caption text-muted-foreground">
            {h.pins.source[pin.query.source]} · {items.length}
          </span>
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon={<PinOff aria-hidden className="size-4" />}
          aria-label={`${h.pins.unpin}: ${pin.title}`}
          title={h.pins.unpin}
          onClick={() => void api.unpin(pin.id).then(() => notify(h.pins.unpinned))}
        />
      </header>
      {items.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-muted-foreground">{h.pins.empty}</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => use(item)} className="flex w-full min-w-0 flex-col items-start px-4 py-2 text-left hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none">
                <span className="w-full truncate text-sm font-medium" title={item.label}>
                  {item.label}
                </span>
                <span className="text-caption text-muted-foreground">{item.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <footer className="flex flex-wrap items-center gap-2 px-4 py-2 text-caption text-muted-foreground">
        <span className="min-w-0 flex-1" title={h.pins.asked(pin.question)}>
          {pin.by === 'ai' ? h.pins.byAi : h.pins.byRules} {h.pins.idleHint}
        </span>
        {items.length > PIN_SHOWN ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setAll((value) => !value);
              void api.usedPin(pin.id);
            }}
          >
            {all ? h.pins.fewer : h.pins.seeAll(items.length)}
          </Button>
        ) : null}
      </footer>
    </Panel>
  );
}

/** Os blocos fixados da conversa, no alto da Sala: até três, lado a lado quando cabe. */
export function PinnedBlocks(): ReactNode {
  const { snapshot, now } = useApp();
  const pins = livePins(snapshot.settings.pins, now);
  if (pins.length === 0) return null;
  return (
    <section aria-label={h.pins.blockLabel} className={cx('grid gap-4', pins.length > 1 && 'md:grid-cols-2', pins.length > 2 && 'xl:grid-cols-3')} data-pinned-blocks>
      {pins.map((pin) => (
        <PinnedBlock key={pin.id} pin={pin} />
      ))}
    </section>
  );
}
