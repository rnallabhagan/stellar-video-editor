import { strings } from '../../i18n/en';

const t = strings.eta;

/**
 * "about 20 s left", rounded to 5 s so it doesn't flicker every tick (the
 * phone's rule, `etaText`); null = too early to tell.
 */
export function etaText(sec: number | null): string {
  if (sec === null) return t.estimating;
  if (sec < 8) return t.almostDone;
  if (sec < 90) return t.seconds(Math.round(sec / 5) * 5);
  return t.minutes(Math.round(sec / 60));
}
