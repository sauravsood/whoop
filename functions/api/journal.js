import { json } from '../_lib/auth.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare('SELECT day, answers, updated_ms FROM journal ORDER BY day DESC LIMIT 1000').all();
  return json({ journal: results.map((r) => ({ day: r.day, answers: JSON.parse(r.answers), updated: r.updated_ms })) });
}
