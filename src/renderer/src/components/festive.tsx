import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { nextSceneDelay, pickScene } from '@shared/domain/settings/festive';
import type { FestiveTheme, ParadeScene } from '@shared/domain/settings/festive';
import { Mascot } from '@/components/mascot';
import { applyFestive, useFestive } from '@/lib/festive';

/**
 * Os enfeites (Ajustes › Enfeites): tudo aqui é só desenho, escondido do
 * leitor de tela, sem receber clique, e parado com "reduzir movimento".
 * O resto (o gorro do Maestro, o sino, o Anotar) é a folha de estilos que
 * veste, olhando o `data-festive` da raiz.
 */

function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const onChange = (): void => setReduced(list.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/* ------------------------------------------------------------------ Natal */

const FLAKES = 42;

/** A neve: cai por baixo das telas (atrás dos cartões), devagar, cada floco no seu ritmo. */
function Snowfall(): ReactNode {
  const flakes = useMemo(
    () =>
      Array.from({ length: FLAKES }, (_, index) => {
        const size = 3 + Math.random() * 5;
        return {
          key: index,
          style: {
            '--x': `${Math.random() * 100}%`,
            '--size': `${size.toFixed(1)}px`,
            '--fall': `${(11 + Math.random() * 14).toFixed(1)}s`,
            '--delay': `${(-Math.random() * 25).toFixed(1)}s`,
            '--drift': `${(Math.random() * 60 - 30).toFixed(0)}px`,
            '--alpha': (0.35 + (size / 8) * 0.5).toFixed(2),
          } as CSSProperties,
        };
      }),
    [],
  );
  return (
    <div aria-hidden className="festive-snow" data-festive-snow>
      {flakes.map((flake) => (
        <span key={flake.key} className="festive-flake" style={flake.style} />
      ))}
    </div>
  );
}

const BULBS = 110;

/** As luzinhas de Natal penduradas embaixo da barra de cima. Só aparecem no tema Natal (a folha de estilos mostra). */
export function FestiveGarland(): ReactNode {
  return (
    <div aria-hidden className="festive-garland" data-festive-garland>
      {Array.from({ length: BULBS }, (_, index) => (
        <span key={index} className="festive-bulb" style={{ '--i': index % 4, '--n': index } as CSSProperties} />
      ))}
    </div>
  );
}

/** O gorro de Papai Noel por cima do logo. Só aparece no tema Natal. */
export function FestiveHat({ className }: { className?: string }): ReactNode {
  return (
    <svg aria-hidden viewBox="0 0 40 32" className={`festive-hat ${className ?? ''}`}>
      <path d="M5 24C8 12 18 4 30 6C34 7 37 12 36 17C33 13 29 12 27 14L33 24Z" fill="#d62f2f" />
      <path d="M27 14C29 12 33 13 36 17" fill="none" stroke="#a51d1d" strokeWidth="1.2" />
      <rect x="2" y="21.5" width="33" height="7" rx="3.5" fill="#f8fafc" />
      <circle cx="36" cy="18" r="3.6" fill="#f8fafc" />
    </svg>
  );
}

/* ---------------------------------------------------------------- Agentes */

/** Uma cena dos agentes no pé da tela. */
function Scene({ scene }: { scene: ParadeScene }): ReactNode {
  const [first, second] = scene.cast;
  const style = { '--scene': `${scene.durationMs}ms` } as CSSProperties;
  if (!first) return null;
  if (scene.kind === 'peek') {
    return (
      <div className="parade-actor parade-peek" style={style}>
        <Mascot id={first.id} mood={first.mood} size="lg" />
      </div>
    );
  }
  if (scene.kind === 'walk') {
    return (
      <div className="parade-actor parade-walk" style={style}>
        <Mascot id={first.id} mood={first.mood} size="lg" />
      </div>
    );
  }
  if (scene.kind === 'chase' && second) {
    return (
      <>
        <div className="parade-actor parade-chase-lead" style={style}>
          <Mascot id={first.id} mood={first.mood} size="lg" />
        </div>
        <div className="parade-actor parade-chase-after" style={style}>
          <Mascot id={second.id} mood={second.mood} size="lg" />
        </div>
      </>
    );
  }
  if (scene.kind === 'fight' && second) {
    return (
      <>
        <div className="parade-actor parade-fight-left" style={style}>
          <Mascot id={first.id} mood={first.mood} size="lg" />
        </div>
        <div className="parade-actor parade-fight-right" style={style}>
          <Mascot id={second.id} mood={second.mood} size="lg" />
        </div>
        <div className="parade-brawl" style={style}>
          <span className="parade-dust parade-dust-1" />
          <span className="parade-dust parade-dust-2" />
          <span className="parade-dust parade-dust-3" />
          <span className="parade-dust parade-dust-4" />
          <span className="parade-bang parade-bang-1">#@!</span>
          <span className="parade-bang parade-bang-2">★</span>
          <span className="parade-bang parade-bang-3">💢</span>
          <span className="parade-bang parade-bang-4">✶</span>
        </div>
      </>
    );
  }
  return null;
}

/**
 * Os agentes passeando: de tempos em tempos (35 a 80 s) uma cena no pé da
 * tela. Não roda com a janela escondida nem com um modal aberto, para não
 * atrapalhar quem está lendo.
 */
function AgentParade(): ReactNode {
  const [scene, setScene] = useState<ParadeScene | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let timer = 0;
    const plan = (delay: number): void => {
      timer = window.setTimeout(() => {
        const busy = document.hidden || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
        if (busy) {
          plan(10_000);
          return;
        }
        const next = pickScene(Math.random);
        setScene(next);
        setRound((value) => value + 1);
        timer = window.setTimeout(() => {
          setScene(null);
          plan(nextSceneDelay(Math.random));
        }, next.durationMs + 200);
      }, delay);
    };
    // A primeira vem logo, para a pessoa ver que o tema ligou.
    plan(3_000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div aria-hidden className="festive-parade" data-festive-parade={scene?.kind ?? ''}>
      {scene ? <Scene key={round} scene={scene} /> : null}
    </div>
  );
}

/* ------------------------------------------------------- estouro do botão */

/**
 * Ao clicar num botão marcado com `data-festive-burst` (o Aprovar, por
 * exemplo), um punhado de flocos (Natal) ou estrelinhas coloridas (Agentes)
 * sai de onde foi o clique. Só enfeite: o clique segue normal.
 */
function burst(theme: FestiveTheme, x: number, y: number): void {
  const layer = document.createElement('div');
  layer.className = 'festive-burst';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  const colors = theme === 'natal' ? ['#ffffff', '#e0f2fe', '#fde68a', '#fca5a5'] : ['#4f46e5', '#db2777', '#16a34a', '#d97706', '#0ea5e9'];
  const glyphs = theme === 'natal' ? ['❄', '✦', '❄', '•'] : ['★', '✦', '●', '★'];
  for (let index = 0; index < 14; index += 1) {
    const piece = document.createElement('span');
    piece.textContent = glyphs[index % glyphs.length] ?? '•';
    piece.style.color = colors[index % colors.length] ?? '#ffffff';
    layer.appendChild(piece);
    const angle = (Math.PI * 2 * index) / 14 + Math.random() * 0.4;
    const reach = 28 + Math.random() * 34;
    piece.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(angle) * reach}px), calc(-50% + ${Math.sin(angle) * reach + 14}px)) scale(1) rotate(${Math.round(Math.random() * 180)}deg)`, opacity: 0 },
      ],
      { duration: 750 + Math.random() * 250, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
    );
  }
  document.body.appendChild(layer);
  window.setTimeout(() => layer.remove(), 1100);
}

/** O que fica na raiz do app: aplica o enfeite e monta a neve ou os agentes. */
export function Festive(): ReactNode {
  const [theme] = useFestive();
  const reduced = useReducedMotion();

  useEffect(() => {
    applyFestive(theme);
  }, [theme]);

  useEffect(() => {
    if (theme === 'none' || reduced) return;
    const onClick = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target.closest('[data-festive-burst]') : null;
      if (!target) return;
      // Um clique pelo teclado não tem posição: sai do meio do botão.
      const box = target.getBoundingClientRect();
      const x = event.clientX || box.left + box.width / 2;
      const y = event.clientY || box.top + box.height / 2;
      burst(theme, x, y);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [theme, reduced]);

  if (theme === 'natal') return <Snowfall />;
  if (theme === 'agents' && !reduced) return <AgentParade />;
  return null;
}
