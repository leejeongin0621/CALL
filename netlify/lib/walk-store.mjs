export const scores = ['before', 'after', 'togetherness', 'empathy', 'satisfaction', 'reuse', 'substitution'];
export const surveyFields = ['id', 'timestamp', 'mode', 'topic', 'duration', 'habit', ...scores];
export const walkFields = ['id', 'started_at', 'last_seen', 'status', 'mode', 'topic', 'before', 'habit', 'planned_minutes', 'survey_submitted'];

export function walkStore(sql) {
  return {
    async saveSurvey(visitor, data) {
      await sql`
        INSERT INTO surveys (id, participant, mode, topic, duration, habit, before, after,
          togetherness, empathy, satisfaction, reuse, substitution)
        VALUES (${data.id}, ${visitor}, ${data.mode}, ${data.topic}, ${data.duration}, ${data.habit},
          ${data.before}, ${data.after}, ${data.togetherness}, ${data.empathy}, ${data.satisfaction},
          ${data.reuse}, ${data.substitution})
        ON CONFLICT (id) DO NOTHING`;
      const [row] = await sql`
        SELECT id, timestamp, mode, topic, duration, habit, before, after, togetherness, empathy,
          satisfaction, reuse, substitution
        FROM surveys WHERE id = ${data.id} AND participant = ${visitor}`;
      return row;
    },

    readSurveys(visitor, mode) {
      return sql`
        SELECT id, timestamp, mode, topic, duration, habit, before, after, togetherness, empathy,
          satisfaction, reuse, substitution
        FROM surveys
        WHERE (${visitor}::uuid IS NULL OR participant = ${visitor})
          AND (${mode}::text IS NULL OR mode = ${mode})
        ORDER BY timestamp DESC, id DESC`;
    },

    async updateWalk(visitor, data) {
      await sql`
        INSERT INTO walks (id, participant, status, mode, topic, before, habit, planned_minutes)
        VALUES (${data.id}, ${visitor}, ${data.status}, ${data.mode}, ${data.topic},
          ${data.before}, ${data.habit}, ${data.planned_minutes})
        ON CONFLICT (id) DO UPDATE SET last_seen = now(), status = EXCLUDED.status, mode = EXCLUDED.mode
        WHERE walks.participant = EXCLUDED.participant AND walks.status = 'open'`;
    },

    readWalks(mode) {
      return sql`
        SELECT walks.id, started_at, last_seen, walks.mode, walks.topic, walks.before, walks.habit, planned_minutes,
          CASE WHEN walks.status = 'open' AND last_seen < now() - interval '2 minutes'
            THEN 'stale' ELSE walks.status END AS status,
          (surveys.id IS NOT NULL)::int AS survey_submitted
        FROM walks LEFT JOIN surveys ON surveys.id = walks.id AND surveys.participant = walks.participant
        WHERE (${mode}::text IS NULL OR walks.mode = ${mode})
        ORDER BY started_at DESC, walks.id DESC`;
    },

    async countWalks(mode) {
      const [counts] = await sql`
        SELECT count(*)::int AS started,
          count(*) FILTER (WHERE walks.status = 'interrupted')::int AS interrupted,
          count(*) FILTER (WHERE walks.status = 'open' AND last_seen < now() - interval '2 minutes')::int AS stale,
          count(surveys.id)::int AS submitted
        FROM walks LEFT JOIN surveys ON surveys.id = walks.id AND surveys.participant = walks.participant
        WHERE (${mode}::text IS NULL OR walks.mode = ${mode})`;
      return counts;
    },
  };
}
