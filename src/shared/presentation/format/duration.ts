/** Tempo gasto, do jeito que as pessoas falam: "menos de 1 min", "40 min", "1 h", "1 h 05". */
export function duration(minutes: number): string {
  const whole = Math.floor(minutes + 1e-9);
  if (whole < 1) return 'menos de 1 min';
  if (whole < 60) return `${whole} min`;
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}
