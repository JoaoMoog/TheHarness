import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { HOME } from "@shared/contracts/routes";
import { Button, Panel } from "@/components/kit";
import { navigate } from "@/lib/router";
import { t } from "@/textos";

/**
 * Uma tela que dá erro ao desenhar não pode deixar o app todo branco: o erro
 * fica preso aqui, a tela mostra o que houve e o resto (menu, cabeçalho,
 * outras telas) continua de pé. Trocar de tela limpa o erro (`key` no uso).
 */
export class ScreenErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(
      "[maestro] uma tela falhou ao desenhar",
      error,
      info.componentStack,
    );
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Panel className="mx-auto my-6 max-w-2xl">
        <div
          role="alert"
          className="flex flex-col gap-3 px-5 py-4"
          data-screen-error
        >
          <h2 className="font-heading text-base font-semibold">
            {t.screenError.title}
          </h2>
          <p className="text-sm text-muted-foreground">{t.screenError.intro}</p>
          <p className="text-sm">{t.screenError.detail}</p>
          <pre className="max-h-40 overflow-auto rounded-md bg-muted px-3 py-2 text-caption whitespace-pre-wrap">
            {error.message}
          </pre>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => this.setState({ error: null })}
            >
              {t.screenError.retry}
            </Button>
            <Button variant="secondary" onClick={() => navigate(HOME)}>
              {t.screenError.home}
            </Button>
          </div>
        </div>
      </Panel>
    );
  }
}
