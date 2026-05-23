export async function generateFullContext(db) {
  const lastSession = await db.get(
    `SELECT session_id FROM Sessions ORDER BY timestamp DESC LIMIT 1`,
  );
  if (!lastSession) throw new Error('No sessions found');

  const modules = await db.all(
    `
    WITH ranked AS (
      SELECT
        name,
        requirements,
        code,
        frontend_id,
        ROW_NUMBER() OVER (
          PARTITION BY frontend_id
          ORDER BY last_updated DESC
        ) AS rn
      FROM containers
      WHERE session_id = ?
    )
    SELECT * FROM ranked WHERE rn = 1 ORDER BY frontend_id ASC
    `,
    [lastSession.session_id],
  );

  const full_context_string = modules
    .map((m, i) => {
      const moduleNumber = i + 1;
      return `
### Module ${moduleNumber}: ${m.name}
**frontend_id:** ${m.frontend_id}

**Functionalities:**
${m.requirements}

**Code:**
${m.code}
`;
    })
    .join('\n\n');

  return { full_context_string };
}
