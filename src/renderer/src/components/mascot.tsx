import type { ReactNode } from 'react';
import type { MascotId, MascotMood } from '@shared/domain/ai/mascots';
import { cx } from '@/components/kit';
import { t } from '@/textos';

/**
 * Os mascotes desenhados (18/12): cada agente é um bichinho original, com um
 * corpo de forma própria, uma cor e um acessório que diz o que ele faz (os
 * óculos de quem lê, o capacete de quem mexe no código, o monóculo de quem
 * revisa...). O humor muda a cara: trabalhando ele pula e olha para o
 * trabalho, esperando você ele levanta as sobrancelhas, ao terminar fecha os
 * olhos sorrindo. Todo movimento só acontece sem "reduzir movimento".
 *
 * É um SVG só, sem imagem de fora, para ficar nítido em qualquer tamanho e
 * nos dois temas (as cores do corpo são as mesmas no claro e no escuro).
 */

type Body = 'round' | 'small' | 'square' | 'drop' | 'cloud' | 'can' | 'shield' | 'capsule' | 'bean';

interface Look {
  body: Body;
  /** A cor do corpo e a da barriga, mais clara. */
  color: string;
  belly: string;
  /** Onde fica o rosto (o meio entre os olhos). */
  face: { x: number; y: number };
}

const LOOKS: Record<MascotId, Look> = {
  maestro: { body: 'round', color: '#4f46e5', belly: '#a5b4fc', face: { x: 31, y: 35 } },
  helper: { body: 'small', color: '#6d79f2', belly: '#c7d2fe', face: { x: 32, y: 38 } },
  organizer: { body: 'square', color: '#65a30d', belly: '#bef264', face: { x: 32, y: 36 } },
  prevalidator: { body: 'round', color: '#8b5cf6', belly: '#ddd6fe', face: { x: 32, y: 35 } },
  reproducer: { body: 'drop', color: '#16a34a', belly: '#bbf7d0', face: { x: 32, y: 41 } },
  fixer: { body: 'square', color: '#2563eb', belly: '#bfdbfe', face: { x: 32, y: 38 } },
  'code-reviewer': { body: 'round', color: '#db2777', belly: '#fbcfe8', face: { x: 32, y: 35 } },
  tester: { body: 'capsule', color: '#0d9488', belly: '#99f6e4', face: { x: 32, y: 35 } },
  cloudformation: { body: 'cloud', color: '#0ea5e9', belly: '#e0f2fe', face: { x: 32, y: 42 } },
  analyst: { body: 'can', color: '#d97706', belly: '#fde68a', face: { x: 32, y: 37 } },
  'release-reviewer': { body: 'shield', color: '#047857', belly: '#a7f3d0', face: { x: 32, y: 31 } },
  'pipeline-explainer': { body: 'capsule', color: '#0e7490', belly: '#a5f3fc', face: { x: 32, y: 35 } },
  writer: { body: 'bean', color: '#e11d48', belly: '#fecdd3', face: { x: 31, y: 36 } },
};

const INK = '#1f1a2e';

function BodyShape({ look }: { look: Look }): ReactNode {
  const { color, belly } = look;
  switch (look.body) {
    case 'round':
      return (
        <>
          <circle cx="32" cy="36" r="22" fill={color} />
          <ellipse cx="32" cy="48" rx="13" ry="7.5" fill={belly} opacity="0.4" />
        </>
      );
    case 'small':
      return (
        <>
          <circle cx="32" cy="39" r="19" fill={color} />
          <ellipse cx="32" cy="50" rx="11" ry="6" fill={belly} opacity="0.4" />
        </>
      );
    case 'square':
      return (
        <>
          <rect x="11" y="16" width="42" height="42" rx="14" fill={color} />
          <rect x="20" y="45" width="24" height="10" rx="5" fill={belly} opacity="0.4" />
        </>
      );
    case 'drop':
      return (
        <>
          <path d="M32 9C40 21 52 30 52 42C52 52 43 58 32 58C21 58 12 52 12 42C12 30 24 21 32 9Z" fill={color} />
          <ellipse cx="32" cy="51" rx="12" ry="5.5" fill={belly} opacity="0.4" />
        </>
      );
    case 'cloud':
      return (
        <>
          <path d="M17 57H47C53.6 57 58 52.4 58 46C58 40 53.6 35.2 47.8 34.6C47 25.6 40.2 19 31.6 19C23.6 19 17.4 24.6 16.2 32C10.4 32.8 6 38 6 44.6C6 51.6 11 57 17 57Z" fill={color} />
          <ellipse cx="32" cy="52" rx="14" ry="4.5" fill={belly} opacity="0.6" />
        </>
      );
    case 'can':
      return (
        <>
          <path d="M13 19V53C13 56.3 21.5 59 32 59C42.5 59 51 56.3 51 53V19Z" fill={color} />
          <path d="M13 47C13 50.3 21.5 53 32 53C42.5 53 51 50.3 51 47" fill="none" stroke={belly} strokeOpacity="0.6" strokeWidth="2" />
          <ellipse cx="32" cy="19" rx="19" ry="6" fill={belly} />
          <ellipse cx="32" cy="19" rx="19" ry="6" fill="none" stroke={color} strokeWidth="1.5" />
        </>
      );
    case 'shield':
      return (
        <>
          <path d="M32 8L54 15.5V33C54 46 44.5 54.5 32 59C19.5 54.5 10 46 10 33V15.5Z" fill={color} />
          <path d="M32 12.5L49.5 18.5V33C49.5 43.5 42 50.5 32 54.3" fill="none" stroke={belly} strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
        </>
      );
    case 'capsule':
      return (
        <>
          <rect x="14" y="13" width="36" height="46" rx="18" fill={color} />
          <ellipse cx="32" cy="51" rx="11" ry="5" fill={belly} opacity="0.4" />
        </>
      );
    case 'bean':
      return (
        <>
          <path d="M20 18C30 10 48 13 52.5 27.5C57 42 50 56.5 34 57.5C18 58.5 9.5 48.5 10.5 36.5C11 28.5 14 22 20 18Z" fill={color} />
          <ellipse cx="31" cy="49" rx="12" ry="6" fill={belly} opacity="0.4" />
        </>
      );
  }
}

/** O que cada um carrega: o que diz, num relance, o trabalho dele. */
function Accessory({ id, look }: { id: MascotId; look: Look }): ReactNode {
  const { x, y } = look.face;
  switch (id) {
    case 'maestro':
      return (
        <>
          {/* O topete e a gravata-borboleta. */}
          <path d="M21 17C24 8.5 37 7 42.5 13.5C37.5 11.8 31.5 12.5 27 17.5C25.2 15.8 23 16 21 17Z" fill="#312e81" />
          <path d="M25 52.5L32 55.5L25 58.5Z M39 52.5L32 55.5L39 58.5Z" fill="#fb7185" />
          <circle cx="32" cy="55.5" r="1.8" fill="#e11d48" />
          {/* A batuta, que rege quando ele trabalha. */}
          <g className="mascot-baton">
            <path d="M51 44L61 28" stroke="#b45309" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="61" cy="28" r="1.6" fill="#fde68a" />
            <circle cx="51" cy="45" r="3.6" fill="#3730a3" />
          </g>
        </>
      );
    case 'helper':
      return (
        <>
          {/* O Maestrinho: um cachinho e a gravata pequena. */}
          <path d="M30 21C28 16 33 13.5 36 16C33.5 16 32.5 18 33 20.5Z" fill="#3730a3" />
          <path d="M27.5 54L32 56L27.5 58Z M36.5 54L32 56L36.5 58Z" fill="#fb7185" />
          <circle cx="32" cy="56" r="1.3" fill="#e11d48" />
        </>
      );
    case 'organizer':
      // Um post-it na cabeça.
      return (
        <g transform="rotate(14 45 13)">
          <rect x="37" y="5" width="16" height="16" rx="2" fill="#fde047" />
          <path d="M40 10.5H50M40 14.5H47.5" stroke="#a16207" strokeWidth="1.5" strokeLinecap="round" />
        </g>
      );
    case 'prevalidator':
      // Os óculos de quem lê.
      return (
        <g fill="#ffffff" fillOpacity="0.14" stroke={INK} strokeWidth="2.2">
          <circle cx={x - 8} cy={y} r="7" />
          <circle cx={x + 8} cy={y} r="7" />
          <path d={`M${x - 1} ${y - 1}Q${x} ${y - 2.5} ${x + 1} ${y - 1}`} fill="none" />
        </g>
      );
    case 'reproducer':
      // As bolhas do frasco: o laboratório onde o bug acontece de novo.
      return (
        <g className="mascot-bubbles" fill="#ffffff" fillOpacity="0.85" stroke="#16a34a" strokeWidth="1.2">
          <circle cx="41" cy="8" r="3" />
          <circle cx="47.5" cy="3.8" r="2" />
          <circle cx="35" cy="3.5" r="1.5" />
        </g>
      );
    case 'fixer':
      // O capacete de obra.
      return (
        <>
          <path d="M14 22C14 9.5 50 9.5 50 22Z" fill="#facc15" />
          <rect x="30" y="9" width="4" height="13" rx="2" fill="#fde047" />
          <rect x="9" y="20" width="46" height="5" rx="2.5" fill="#eab308" />
        </>
      );
    case 'code-reviewer':
      // O monóculo, numa corrente.
      return (
        <>
          <circle cx={x + 8} cy={y} r="7.2" fill="#ffffff" fillOpacity="0.15" stroke="#f59e0b" strokeWidth="2.4" />
          <path d={`M${x + 14.5} ${y + 3}C${x + 19} ${y + 9} ${x + 17} ${y + 14} ${x + 13} ${y + 17}`} fill="none" stroke="#f59e0b" strokeWidth="1.4" strokeDasharray="1.5 2" strokeLinecap="round" />
        </>
      );
    case 'tester':
      // A antena com o visto.
      return (
        <>
          <path d="M32 13.5V8" stroke="#0f766e" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="32" cy="6" r="5" fill="#ffffff" stroke="#0f766e" strokeWidth="1.6" />
          <path d="M29.6 6.2L31.4 8L34.6 4.6" fill="none" stroke="#0f766e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case 'cloudformation':
      // Brilhinhos: a nuvem conferida.
      return (
        <g className="mascot-sparkles" fill="#fde047">
          <path d="M52 14L53.2 17.8L57 19L53.2 20.2L52 24L50.8 20.2L47 19L50.8 17.8Z" />
          <path d="M10 18L10.8 20.2L13 21L10.8 21.8L10 24L9.2 21.8L7 21L9.2 20.2Z" />
        </g>
      );
    case 'analyst':
      // Uma lupinha de quem só olha o banco.
      return (
        <>
          <circle cx="53" cy="47" r="4.5" fill="#ffffff" fillOpacity="0.7" stroke="#92400e" strokeWidth="2" />
          <path d="M56.2 50.2L60 54" stroke="#a16207" strokeWidth="2.6" strokeLinecap="round" />
        </>
      );
    case 'release-reviewer':
      // A estrela de quem guarda a produção.
      return <path d="M32 42.5L33.9 46.6L38.4 47.1L35 50.1L36 54.5L32 52.2L28 54.5L29 50.1L25.6 47.1L30.1 46.6Z" fill="#fde047" />;
    case 'pipeline-explainer':
      // O periscópio: espia a pipeline por dentro.
      return (
        <>
          <rect x="41" y="3" width="5" height="16" rx="2" fill="#64748b" />
          <rect x="41" y="2" width="12" height="5.5" rx="2.5" fill="#64748b" />
          <circle cx="52" cy="4.8" r="1.6" fill="#a5f3fc" />
        </>
      );
    case 'writer':
      // A pena de escrever.
      return (
        <>
          <path d="M37 17C42 6 53 1.5 58.5 2.5C57 9 49 17.5 40 19.5Z" fill="#fde68a" stroke="#d97706" strokeWidth="1.2" />
          <path d="M39.5 19C45 13 50 9 55 5" fill="none" stroke="#d97706" strokeWidth="1" strokeLinecap="round" />
        </>
      );
  }
}

/** Os olhos, as sobrancelhas, as bochechas e a boca, conforme o humor. */
function Face({ look, mood }: { look: Look; mood: MascotMood }): ReactNode {
  const { x, y } = look.face;
  const left = x - 8;
  const right = x + 8;
  const mouthY = y + 10;
  const cheeks = (
    <g fill="#fb7185" opacity={mood === 'done' ? 0.55 : 0.3}>
      <ellipse cx={left - 4} cy={y + 6} rx="3" ry="1.8" />
      <ellipse cx={right + 4} cy={y + 6} rx="3" ry="1.8" />
    </g>
  );
  if (mood === 'done') {
    // Olhos fechados de alegria e um sorrisão.
    return (
      <>
        {cheeks}
        <path d={`M${left - 4} ${y + 1}Q${left} ${y - 4.5} ${left + 4} ${y + 1}M${right - 4} ${y + 1}Q${right} ${y - 4.5} ${right + 4} ${y + 1}`} fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        <path d={`M${x - 5} ${mouthY - 1.5}Q${x} ${mouthY + 5} ${x + 5} ${mouthY - 1.5}Z`} fill={INK} />
        <path d={`M${x - 2.4} ${mouthY + 1.6}Q${x} ${mouthY + 3.4} ${x + 2.4} ${mouthY + 1.6}`} fill="none" stroke="#fb7185" strokeWidth="1.4" strokeLinecap="round" />
      </>
    );
  }
  // Para onde olha: o trabalho fica embaixo, a pergunta em cima.
  const look2 = mood === 'working' ? { dx: 1.2, dy: 1.4 } : mood === 'waiting' ? { dx: 0, dy: -1.4 } : mood === 'failed' ? { dx: 0, dy: 1.2 } : { dx: 0, dy: 0 };
  const sleepy = mood === 'queued';
  const eye = (cx: number): ReactNode => (
    <g key={cx}>
      <ellipse cx={cx} cy={y} rx="5" ry="5.8" fill="#ffffff" />
      <circle cx={cx + look2.dx} cy={y + look2.dy} r="3" fill={INK} />
      <circle cx={cx + look2.dx + 1} cy={y + look2.dy - 1.1} r="0.9" fill="#ffffff" />
      {/* Na fila: as pálpebras meio fechadas. */}
      {sleepy ? <path d={`M${cx - 5} ${y - 6}H${cx + 5}V${y + 0.3}Q${cx} ${y + 1.5} ${cx - 5} ${y + 0.3}Z`} fill={look.color} /> : null}
    </g>
  );
  const brows =
    mood === 'waiting' ? (
      <path d={`M${left - 4} ${y - 8.5}Q${left} ${y - 11} ${left + 4} ${y - 9}M${right - 4} ${y - 9}Q${right} ${y - 11} ${right + 4} ${y - 8.5}`} fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
    ) : mood === 'failed' ? (
      <path d={`M${left - 4} ${y - 7}L${left + 3.5} ${y - 9.5}M${right - 3.5} ${y - 9.5}L${right + 4} ${y - 7}`} fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
    ) : mood === 'working' ? (
      <path d={`M${left - 3.5} ${y - 8.5}L${left + 3.5} ${y - 7.5}M${right - 3.5} ${y - 7.5}L${right + 3.5} ${y - 8.5}`} fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
    ) : null;
  const mouth =
    mood === 'working' ? (
      <ellipse cx={x + 0.5} cy={mouthY} rx="2.4" ry="2.1" fill={INK} />
    ) : mood === 'waiting' ? (
      <path d={`M${x - 3} ${mouthY}H${x + 3}`} stroke={INK} strokeWidth="2" strokeLinecap="round" />
    ) : mood === 'failed' ? (
      <path d={`M${x - 3.5} ${mouthY + 1.5}Q${x} ${mouthY - 2} ${x + 3.5} ${mouthY + 1.5}`} fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    ) : sleepy ? (
      <path d={`M${x - 2} ${mouthY}H${x + 2}`} stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
    ) : (
      <path d={`M${x - 4} ${mouthY - 1}Q${x} ${mouthY + 3} ${x + 4} ${mouthY - 1}`} fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    );
  return (
    <>
      {cheeks}
      <g className="mascot-eyes">{[eye(left), eye(right)]}</g>
      {brows}
      {mouth}
    </>
  );
}

/** O gorro de Papai Noel do Maestro e do Maestrinho: só aparece com o enfeite de Natal (a folha de estilos mostra). */
function ChristmasHat({ small }: { small: boolean }): ReactNode {
  return (
    <g className="festive-mascot-hat" transform={small ? 'translate(5.5 8) scale(0.83)' : undefined}>
      <path d="M13 18C14 7 25 0.5 37 2.5C45 3.8 51 9 54.5 15.5C50.5 12.5 46.5 12.3 44 14.2L48.5 16.5Z" fill="#d62f2f" />
      <path d="M44 14.2C46.5 12.3 50.5 12.5 54.5 15.5" fill="none" stroke="#a51d1d" strokeWidth="1" />
      <path d="M10.5 16.5Q31 9.5 51.5 15L52 21Q31 15.5 11 22.5Z" fill="#f8fafc" />
      <circle cx="55" cy="16.5" r="3.6" fill="#f8fafc" />
    </g>
  );
}

const SIZES = { xs: 24, sm: 32, md: 44, lg: 56, xl: 72 } as const;
export type MascotSize = keyof typeof SIZES;

/**
 * Um mascote. Sem `label` ele é só enfeite (o nome está escrito ao lado);
 * com `label`, quem usa leitor de tela ouve quem é e como está.
 */
export function Mascot({ id, mood = 'idle', size = 'md', label, className }: { id: MascotId; mood?: MascotMood; size?: MascotSize; label?: string; className?: string }): ReactNode {
  const look = LOOKS[id];
  const px = SIZES[size];
  return (
    <svg
      viewBox="0 0 64 64"
      width={px}
      height={px}
      className={cx('mascot shrink-0 overflow-visible', `mascot-${mood}`, className)}
      data-mascot={id}
      data-mood={mood}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <g className="mascot-figure">
        <ellipse cx="32" cy="61" rx="15" ry="2.4" fill="currentColor" opacity="0.12" className="mascot-shadow" />
        <g className="mascot-body">
          <BodyShape look={look} />
          <Face look={look} mood={mood} />
          <Accessory id={id} look={look} />
          {id === 'maestro' || id === 'helper' ? <ChristmasHat small={id === 'helper'} /> : null}
        </g>
      </g>
    </svg>
  );
}

/** "Lia · Pré-validador": o nome do personagem e o papel dele. */
export function mascotName(id: MascotId): string {
  return t.mascots.names[id];
}
