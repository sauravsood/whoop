import { json } from '../_lib/auth.js';
import { tables, days } from '../_lib/tables.js';

// The three scores of the newest two days, and nothing else, for the widget script.
export async function onRequestGet({ env }) {
  await tables(env);
  return json({ days: (await days(env, 2)).map(({ day, updated, recovery, sleepPct, strain }) => ({ day, updated, recovery, sleepPct, strain })) });
}
