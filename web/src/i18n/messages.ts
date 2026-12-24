import { t, tMaybe } from './index';
import type { TKey } from './index';

/** Translate a toy name (DRAGON, KRAKEN, GOLEM …); unknown names are shown as they are. */
export function toyName(name: string): string {
  return tMaybe(`toy.${name}`) ?? name;
}

/** Title of a mission kind, e.g. "Bank Breaker" or "Slay the KRAKEN". */
export function missionTitle(kind: string, toy = ''): string {
  return tMaybe(`mission.${kind}`, { toy: toyName(toy) }) ?? kind;
}

/** Translate a ramp or target name printed on a table (ARCANA, SUN …); names from the editor are shown as they are. */
export function tableLabel(label: string): string {
  return tMaybe(`label.${label}`) ?? label;
}

/** Translate an error message from the server or the table import; a number in it is looked up as {n}. */
export function errorText(message: string): string {
  const n = /\d+/.exec(message)?.[0];
  const key = n ? message.replace(n, '{n}') : message;
  return tMaybe(`err.${key}`, n ? { n } : undefined) ?? message.charAt(0).toUpperCase() + message.slice(1);
}

export function missionDesc(kind: string, target: number, toy = ''): string {
  return tMaybe(`mission.${kind}.desc`, { target, toy: toyName(toy) }) ?? '';
}

/** Translate a backbox message (key + JSON parameters) into a main line and an optional sub line. */
export function messageText(key: string, paramsJson: string): { main: string; sub: string } {
  if (!key) return { main: '', sub: '' };
  let params: Record<string, string | number> = {};
  try {
    params = JSON.parse(paramsJson || '{}') as Record<string, string | number>;
  } catch {
    /* ignore */
  }
  if (typeof params.name === 'string') params = { ...params, name: toyName(params.name) };
  if (typeof params.label === 'string') params = { ...params, label: tableLabel(params.label) };
  if (typeof params.kind === 'string') params = { ...params, title: missionTitle(params.kind, String(params.toy ?? '')) };
  const main = tMaybe(`msg.${key}`, params) ?? key;
  const sub = tMaybe(`msg.${key}.sub`, params) ?? '';
  return { main, sub };
}

export type { TKey };
export { t };
