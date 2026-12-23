import {analyze,ready} from '../inference/rca.ts'
import type {Query} from './intake.ts'

// A committed claim consumes the only attempt, even if the process dies before fetch.
export async function runOne(query:Query) {
  if (!ready()) return false
  await query(`
    WITH expired AS (
      UPDATE inference_jobs SET finished_at=now()
      WHERE finished_at IS NULL AND claimed_at < now()-interval '1 minute'
      RETURNING event
    ) INSERT INTO inference_results(event,result)
      SELECT event,'{"status":"unknown","usage":null,"hypothesis":null}' FROM expired`)
  const {rows:[job]} = await query(`
    UPDATE inference_jobs SET claimed_at=now()
    WHERE event=(SELECT event FROM inference_jobs WHERE claimed_at IS NULL
      ORDER BY event LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING event::text AS id`)
  if (!job) return false
  const result = await analyze(query,job.id)
  await query(`
    WITH finished AS (
      UPDATE inference_jobs SET finished_at=now() WHERE event=$1 AND finished_at IS NULL
      RETURNING event
    ) INSERT INTO inference_results(event,result) SELECT event,$2::jsonb FROM finished`,
    [job.id,JSON.stringify(result)])
  return true
}
