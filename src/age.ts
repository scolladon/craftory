const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

export const ageOf = (since: string): string => {
  const elapsed = Date.now() - Date.parse(since);
  const minutes = Math.floor(elapsed / MS_PER_MINUTE);
  if (minutes < 1) return 'less than 1 min';
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return `${hours} h ${minutes % MINUTES_PER_HOUR} min`;
};
