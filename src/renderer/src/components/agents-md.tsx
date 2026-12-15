import { FileText, Send } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { AgentsMdProposal } from '@shared/contracts/api';
import { Button, CancelButton, Field, Modal, Pill, Segmented, Select, TextArea } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const a = t.dezembro.agentsMd;

/** O botão do Cérebro que abre o modal; só aparece com um repositório clonado. */
export function AgentsMdButton(): ReactNode {
  const { snapshot, open } = useApp();
  const cloned = snapshot.repositories.filter((each) => each.localPath);
  if (cloned.length === 0) return null;
  return (
    <Button variant="ghost" icon={<FileText aria-hidden className="size-4" />} onClick={() => open({ kind: 'agents-md', repositoryId: cloned[0]!.id })}>
      {a.open}
    </Button>
  );
}

/**
 * "Escrever AGENTS.md" (ideia 6): o Cérebro escreve o arquivo do repositório
 * com o que já sabe; a pessoa confere, edita e manda para "Para aprovar". Só o
 * "Aprovar" de lá abre o PR.
 */
export function AgentsMdDialog({ repositoryId: first }: { repositoryId?: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const cloned = snapshot.repositories.filter((each) => each.localPath);
  const [repositoryId, setRepositoryId] = useState(first ?? cloned[0]?.id ?? '');
  const [proposal, setProposal] = useState<AgentsMdProposal | null>(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const textId = useId();
  const asked = useRef(0);

  useEffect(() => {
    if (!repositoryId) return;
    const round = ++asked.current;
    setProposal(null);
    setProblem(null);
    void api
      .proposeAgentsMd(repositoryId)
      .then((answer) => {
        if (round !== asked.current) return;
        setProposal(answer);
        setText(answer.text);
      })
      .catch((error: unknown) => round === asked.current && setProblem(error instanceof Error ? error.message : String(error)));
  }, [api, repositoryId]);

  async function send(): Promise<void> {
    if (!text.trim()) {
      setProblem(a.empty);
      return;
    }
    setBusy(true);
    try {
      await api.sendAgentsMd(repositoryId, text);
      notify(a.sent);
      close();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const name = proposal?.repository ?? cloned.find((each) => each.id === repositoryId)?.name ?? '';
  return (
    <Modal
      title={a.title(name)}
      onClose={close}
      width="lg"
      kind="pr"
      footer={
        <>
          <CancelButton />
          <Button variant="primary" busy={busy} disabled={!proposal || busy} icon={<Send aria-hidden className="size-4" />} onClick={() => void send()}>
            {a.send}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{a.intro}</p>
        {cloned.length === 0 ? <p className="rounded-md bg-muted px-3 py-2 text-sm">{a.noRepos}</p> : null}
        {cloned.length > 1 ? (
          <Field label={a.pickRepo} htmlFor={`${textId}-repo`}>
            <Select id={`${textId}-repo`} value={repositoryId} onChange={(event) => setRepositoryId(event.target.value)}>
              {cloned.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {!proposal && !problem ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Spinner />
            {a.writing}
          </p>
        ) : null}
        {proposal ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={proposal.by === 'ai' ? 'info' : 'warn'}>{proposal.by === 'ai' ? a.byAi : a.byRules}</Pill>
              <span className="text-caption text-muted-foreground">{a.branchTarget(proposal.target)}</span>
              <span className="flex-1" />
              <Segmented size="sm" label={a.edit} value={mode} options={[{ value: 'edit', label: a.edit }, { value: 'preview', label: a.preview }]} onChange={setMode} />
            </div>
            {proposal.exists ? <p className="rounded-md bg-muted px-3 py-2 text-sm">{a.already}</p> : null}
            {mode === 'edit' ? (
              <>
                <label htmlFor={textId} className="sr-only">
                  AGENTS.md
                </label>
                <TextArea id={textId} value={text} onChange={(event) => setText(event.target.value)} rows={16} spellCheck={false} className="font-mono text-caption leading-relaxed" />
              </>
            ) : (
              <pre className="max-h-[26rem] overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-caption leading-relaxed whitespace-pre-wrap">{text}</pre>
            )}
          </>
        ) : null}
        {problem ? (
          <p className="rounded-md bg-warning-soft px-3 py-2 text-sm" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
