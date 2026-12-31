const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

export const lengthText = (elapsedMs: number): string => {
  const minutes = Math.floor(elapsedMs / MS_PER_MINUTE);
  if (minutes < 1) return 'less than 1 min';
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return `${hours} h ${minutes % MINUTES_PER_HOUR} min`;
};

export const ageOf = (since: string): string =>
  lengthText(Date.now() - Date.parse(since));
