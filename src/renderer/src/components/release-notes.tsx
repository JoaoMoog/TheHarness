import type { ReactNode } from 'react';
import type { ReleaseNotes } from '@shared/domain/model';
import { Button } from '@/components/kit';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PostToTeamButton } from '@/components/rituals';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** As notas de versão em dois textos, cada um com o seu botão de copiar: para o negócio e para o time técnico. */
export function ReleaseNotesView({ notes, notify, release }: { notes: ReleaseNotes; notify: (text: string) => void; release?: { id: string; name: string } }): ReactNode {
  const { api } = useApp();
  const r = t.release;
  const texts = [
    { id: 'business', label: r.notesBusiness, text: notes.text },
    ...(notes.technical ? [{ id: 'technical', label: r.notesTechnical, text: notes.technical }] : []),
  ];
  const view = (text: string) => (
    <div className="flex flex-col gap-2 pt-2">
      <pre className="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 font-sans text-sm">{text}</pre>
      <div className="flex flex-wrap items-start gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard?.writeText(text).catch(() => undefined);
            notify(r.notesCopied);
            // Copiar as notas de uma Subida no ar conta como "postei as notas": é o que as receitas aprendem.
            if (release) void api.didThis('notes-teams', release.id).catch(() => undefined);
          }}
        >
          {r.copyNotes}
        </Button>
        {release ? <PostToTeamButton origin="notes" releaseId={release.id} primary={false} size="sm" text={() => t.habits.notesPost(release.name, text)} /> : null}
      </div>
    </div>
  );
  if (texts.length === 1) return view(notes.text);
  return (
    <Tabs defaultValue="business" className="pt-1">
      <TabsList>
        {texts.map((each) => (
          <TabsTrigger key={each.id} value={each.id}>
            {each.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {texts.map((each) => (
        <TabsContent key={each.id} value={each.id}>
          {view(each.text)}
        </TabsContent>
      ))}
    </Tabs>
  );
}
