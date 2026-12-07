//! A project's page: what its chats did, which agents did it, and when (owner, 5 December 2026:
//! "if you go into projects, that you can see every chat that you made in that project ... your
//! most use harnesses. Just basic analytics").
//!
//! Read on a read-only connection of its own on a blocking thread, as line edits are counted
//! ([`super::line_edits::count_pass`]): a project with years of turns is a long read, and the
//! writer carries every live chat. Counts alone: no prompt, path or value is read. Deleted chats
//! are left out; archived ones count, since their work was done.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use ghost_protocol::Millis;
use ghost_protocol::activity::{
    ActivityBucket, ProjectAgentUse, ProjectChatTurns, ProjectOverview,
};
use rusqlite::{Connection, OpenFlags, params};

use super::line_edits::BUCKET_MS;

const DAY_MS: Millis = 24 * 60 * 60 * 1000;

/// How far back the activity strip reaches.
pub(crate) const ACTIVITY_DAYS: Millis = 30;

/// A chat counts as active this week when it began a turn in the last this many days.
const ACTIVE_DAYS: Millis = 7;

/// [`read`] on a read-only connection to the profile's database.
pub(crate) fn read_pass(
    db: &Path,
    project_id: &str,
    now: Millis,
) -> rusqlite::Result<ProjectOverview> {
    let conn = Connection::open_with_flags(
        db,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    conn.busy_timeout(Duration::from_secs(5))?;
    read(&conn, project_id, now)
}

/// A count read from SQLite, as the page shows it.
fn count(value: i64) -> u32 {
    u32::try_from(value.max(0)).unwrap_or(u32::MAX)
}

/// One project's overview at `now`. An agent reached two ways (Claude Code natively and through
/// its ACP adapter) is one agent here, named as the catalog names it.
pub(crate) fn read(
    conn: &Connection,
    project_id: &str,
    now: Millis,
) -> rusqlite::Result<ProjectOverview> {
    let chats = conn
        .prepare_cached("SELECT COUNT(*) FROM chats WHERE project_id = ?1 AND deleted = 0")?
        .query_row(params![project_id], |row| row.get::<_, i64>(0))
        .map(count)?;

    // Every turn of the project's chats: one pass, folded here.
    let since = now - ACTIVITY_DAYS * DAY_MS;
    let week = now - ACTIVE_DAYS * DAY_MS;
    let mut turns = 0u32;
    let mut worked_ms = 0u64;
    let mut agents: HashMap<String, (u32, HashSet<String>)> = HashMap::new();
    let mut per_chat: BTreeMap<String, (u32, Millis)> = BTreeMap::new();
    let mut active = HashSet::new();
    let mut activity: BTreeMap<Millis, u32> = BTreeMap::new();
    let mut rows = conn.prepare_cached(
        "SELECT t.chat_id, COALESCE(t.source_agent, s.agent_id, c.active_agent, ''), \
         t.started_at, t.ended_at \
         FROM chats c JOIN turns t ON t.chat_id = c.id \
         LEFT JOIN agent_sessions s ON s.id = t.agent_session_id \
         WHERE c.project_id = ?1 AND c.deleted = 0",
    )?;
    let mut found = rows.query(params![project_id])?;
    while let Some(row) = found.next()? {
        let chat: String = row.get(0)?;
        let agent: String = row.get(1)?;
        let started: Millis = row.get(2)?;
        let ended: Option<Millis> = row.get(3)?;
        turns = turns.saturating_add(1);
        if let Some(ended) = ended {
            worked_ms = worked_ms.saturating_add(u64::try_from(ended - started).unwrap_or(0));
        }
        if started >= week {
            active.insert(chat.clone());
        }
        if started >= since {
            let bucket = started - started.rem_euclid(BUCKET_MS);
            *activity.entry(bucket).or_insert(0) += 1;
        }
        let used = agents
            .entry(ghost_agents::agent_of(&agent).to_owned())
            .or_default();
        used.0 = used.0.saturating_add(1);
        used.1.insert(chat.clone());
        let chat_turns = per_chat.entry(chat).or_insert((0, started));
        chat_turns.0 = chat_turns.0.saturating_add(1);
        chat_turns.1 = chat_turns.1.max(started);
    }
    drop(found);

    let lines = conn
        .prepare_cached(
            "SELECT IFNULL(SUM(e.lines), 0) FROM chats c JOIN line_edits e ON e.chat_id = c.id \
             WHERE c.project_id = ?1 AND c.deleted = 0",
        )?
        .query_row(params![project_id], |row| row.get::<_, i64>(0))?;

    let mut agents: Vec<ProjectAgentUse> = agents
        .into_iter()
        .map(|(agent, (turns, chats))| ProjectAgentUse {
            agent,
            turns,
            chats: u32::try_from(chats.len()).unwrap_or(u32::MAX),
        })
        .collect();
    agents.sort_by(|a, b| b.turns.cmp(&a.turns).then_with(|| a.agent.cmp(&b.agent)));

    Ok(ProjectOverview {
        project_id: project_id.to_owned(),
        chats,
        active_this_week: u32::try_from(active.len()).unwrap_or(u32::MAX),
        turns,
        worked_ms,
        lines: u64::try_from(lines).unwrap_or(0),
        // The caller says whether every ended turn was counted first.
        lines_complete: true,
        tokens: tokens(conn, project_id)?,
        agents,
        chat_turns: per_chat
            .into_iter()
            .map(|(chat_id, (turns, last))| ProjectChatTurns {
                chat_id,
                turns,
                last_turn_at: Some(last),
            })
            .collect(),
        activity: activity
            .into_iter()
            .map(|(at, turns)| ActivityBucket { at, turns })
            .collect(),
    })
}

/// The input and output tokens the project's turns reported. A turn's own usage counts once. An
/// agent that reports its session's running total instead (Hermes, Cursor) counts each session's
/// largest total once, so a long session is not added up turn after turn. A row that is not JSON
/// (a salvaged one) reads as nothing instead of failing the page.
fn tokens(conn: &Connection, project_id: &str) -> rusqlite::Result<u64> {
    let mut statement = conn.prepare_cached(
        "SELECT IFNULL(t.agent_session_id, t.chat_id), \
         IIF(json_valid(e.payload), IFNULL(json_extract(e.payload, '$.usage.scope'), 'turn'), NULL), \
         IIF(json_valid(e.payload), \
             IFNULL(json_extract(e.payload, '$.usage.input_tokens'), 0) \
             + IFNULL(json_extract(e.payload, '$.usage.output_tokens'), 0), 0) \
         FROM chats c JOIN turns t ON t.chat_id = c.id \
         JOIN events e ON e.turn_id = t.id AND e.kind = 'turn_ended' \
         WHERE c.project_id = ?1 AND c.deleted = 0",
    )?;
    let mut per_turn = 0u64;
    let mut sessions: HashMap<String, u64> = HashMap::new();
    let mut found = statement.query(params![project_id])?;
    while let Some(row) = found.next()? {
        let session: String = row.get(0)?;
        let scope: Option<String> = row.get(1)?;
        let used = u64::try_from(row.get::<_, i64>(2)?).unwrap_or(0);
        match scope.as_deref() {
            Some("session") => {
                let total = sessions.entry(session).or_insert(0);
                *total = (*total).max(used);
            }
            Some(_) => per_turn = per_turn.saturating_add(used),
            None => {}
        }
    }
    Ok(sessions
        .into_values()
        .fold(per_turn, |sum, total| sum.saturating_add(total)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The tables the overview reads, as the migrations leave them, with nothing else.
    fn database() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE projects (id TEXT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0);
             CREATE TABLE chats (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, active_agent TEXT,
               deleted INTEGER NOT NULL DEFAULT 0);
             CREATE INDEX chats_project_id ON chats (project_id);
             CREATE TABLE agent_sessions (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL,
               agent_id TEXT NOT NULL);
             CREATE TABLE turns (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, agent_session_id TEXT,
               seq INTEGER NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER,
               source_agent TEXT, UNIQUE (chat_id, seq));
             CREATE TABLE events (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, turn_id TEXT,
               seq INTEGER NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL);
             CREATE INDEX events_turn_ended ON events (turn_id, seq) WHERE kind = 'turn_ended';
             CREATE TABLE line_edits (turn_id TEXT NOT NULL, chat_id TEXT NOT NULL,
               agent TEXT NOT NULL, at INTEGER NOT NULL, lines INTEGER NOT NULL,
               PRIMARY KEY (turn_id, at));
             CREATE INDEX line_edits_chat ON line_edits(chat_id);
             INSERT INTO projects (id) VALUES ('p'), ('other');",
        )
        .unwrap();
        conn
    }

    fn chat(conn: &Connection, id: &str, project: &str, deleted: bool) {
        conn.execute(
            "INSERT INTO chats (id, project_id, active_agent, deleted) VALUES (?1, ?2, 'claude', ?3)",
            params![id, project, deleted],
        )
        .unwrap();
    }

    #[allow(clippy::too_many_arguments)]
    fn turn(
        conn: &Connection,
        id: &str,
        chat: &str,
        session: Option<(&str, &str)>,
        seq: i64,
        started: Millis,
        ended: Option<Millis>,
        usage: Option<&str>,
    ) {
        if let Some((session, agent)) = session {
            conn.execute(
                "INSERT OR IGNORE INTO agent_sessions (id, chat_id, agent_id) VALUES (?1, ?2, ?3)",
                params![session, chat, agent],
            )
            .unwrap();
        }
        conn.execute(
            "INSERT INTO turns (id, chat_id, agent_session_id, seq, started_at, ended_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                id,
                chat,
                session.map(|(session, _)| session),
                seq,
                started,
                ended
            ],
        )
        .unwrap();
        if let Some(usage) = usage {
            conn.execute(
                "INSERT INTO events (id, chat_id, turn_id, seq, kind, payload) \
                 VALUES (?1, ?2, ?3, ?4, 'turn_ended', ?5)",
                params![
                    format!("{id}-end"),
                    chat,
                    id,
                    seq * 10,
                    format!(
                        r#"{{"type":"turn_ended","turn_id":"{id}","stop_reason":"end_turn","usage":{usage},"duration_ms":null,"recovered":false}}"#
                    )
                ],
            )
            .unwrap();
        }
    }

    #[test]
    fn a_projects_page_counts_its_own_chats_turns_agents_and_tokens() {
        let conn = database();
        let now: Millis = 100 * DAY_MS;
        chat(&conn, "a", "p", false);
        chat(&conn, "b", "p", false);
        chat(&conn, "gone", "p", true);
        chat(&conn, "elsewhere", "other", false);
        let turn_usage = r#"{"input_tokens":100,"output_tokens":20,"cache_read_tokens":5000,"cache_write_tokens":null,"reasoning_tokens":null,"scope":"turn"}"#;
        // Chat a: two Claude Code turns this week, one through its ACP adapter.
        turn(
            &conn,
            "a1",
            "a",
            Some(("sa", "claude")),
            1,
            now - DAY_MS,
            Some(now - DAY_MS + 60_000),
            Some(turn_usage),
        );
        turn(
            &conn,
            "a2",
            "a",
            Some(("sa2", "claude-acp")),
            2,
            now - 2 * DAY_MS,
            Some(now - 2 * DAY_MS + 30_000),
            Some(turn_usage),
        );
        // Chat b: a Hermes session reporting its running total, three turns, 40 days ago.
        let session = |total: u64| {
            format!(
                r#"{{"input_tokens":{total},"output_tokens":0,"cache_read_tokens":null,"cache_write_tokens":null,"reasoning_tokens":null,"scope":"session"}}"#
            )
        };
        for (seq, total) in [(1, 1_000), (2, 3_000), (3, 2_500)] {
            turn(
                &conn,
                &format!("b{seq}"),
                "b",
                Some(("sh", "hermes")),
                seq,
                now - 40 * DAY_MS,
                Some(now - 40 * DAY_MS + 1_000),
                Some(&session(total)),
            );
        }
        // A turn still running counts as a turn, without time; a salvaged row counts no tokens.
        turn(
            &conn,
            "b4",
            "b",
            Some(("sh", "hermes")),
            4,
            now - 41 * DAY_MS,
            None,
            None,
        );
        conn.execute(
            "INSERT INTO events (id, chat_id, turn_id, seq, kind, payload) VALUES ('bad', 'b', 'b4', 99, 'turn_ended', 'not json')",
            [],
        )
        .unwrap();
        // Deleted chats and other projects count nothing.
        turn(
            &conn,
            "g1",
            "gone",
            Some(("sg", "codex")),
            1,
            now,
            Some(now + 5),
            Some(turn_usage),
        );
        turn(
            &conn,
            "e1",
            "elsewhere",
            Some(("se", "codex")),
            1,
            now,
            Some(now + 5),
            Some(turn_usage),
        );
        conn.execute_batch(
            "INSERT INTO line_edits VALUES ('a1', 'a', 'claude', 0, 12), ('a2', 'a', 'claude', 0, 3),
               ('g1', 'gone', 'codex', 0, 50), ('e1', 'elsewhere', 'codex', 0, 70);",
        )
        .unwrap();

        let overview = read(&conn, "p", now).unwrap();
        assert_eq!(overview.chats, 2);
        assert_eq!(overview.turns, 6);
        assert_eq!(overview.active_this_week, 1);
        assert_eq!(overview.worked_ms, 60_000 + 30_000 + 3 * 1_000);
        assert_eq!(overview.lines, 15);
        // 120 for each of a's turns (cache reads are not counted), and Hermes' largest total once.
        assert_eq!(overview.tokens, 240 + 3_000);
        assert_eq!(
            overview.agents,
            vec![
                ProjectAgentUse {
                    agent: "hermes".into(),
                    turns: 4,
                    chats: 1
                },
                // Claude Code's two connections are one agent, in one chat.
                ProjectAgentUse {
                    agent: "claude".into(),
                    turns: 2,
                    chats: 1
                },
            ]
        );
        assert_eq!(
            overview.chat_turns,
            vec![
                ProjectChatTurns {
                    chat_id: "a".into(),
                    turns: 2,
                    last_turn_at: Some(now - DAY_MS)
                },
                ProjectChatTurns {
                    chat_id: "b".into(),
                    turns: 4,
                    last_turn_at: Some(now - 40 * DAY_MS)
                },
            ]
        );
        // Only the last 30 days, by quarter hour.
        assert_eq!(
            overview
                .activity
                .iter()
                .map(|bucket| bucket.turns)
                .sum::<u32>(),
            2
        );
        assert!(
            overview
                .activity
                .iter()
                .all(|bucket| bucket.at % BUCKET_MS == 0)
        );
    }

    #[test]
    fn an_empty_project_reads_as_nothing_yet() {
        let conn = database();
        let overview = read(&conn, "p", 1_000).unwrap();
        assert_eq!(overview.chats, 0);
        assert_eq!(overview.turns, 0);
        assert_eq!(overview.tokens, 0);
        assert!(overview.agents.is_empty() && overview.activity.is_empty());
    }

    /// The page reads through the project's chats and each turn's own rows, never a whole table.
    #[test]
    fn the_overview_reads_through_indexes() {
        let conn = database();
        let plan = |sql: &str| -> String {
            let mut statement = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}")).unwrap();
            let rows = statement
                .query_map(params!["p"], |row| row.get::<_, String>(3))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap();
            rows.join("\n")
        };
        let turns = plan(
            "SELECT t.chat_id FROM chats c JOIN turns t ON t.chat_id = c.id \
             LEFT JOIN agent_sessions s ON s.id = t.agent_session_id \
             WHERE c.project_id = ?1 AND c.deleted = 0",
        );
        assert!(turns.contains("chats_project_id"), "{turns}");
        assert!(!turns.contains("SCAN t"), "{turns}");
        let tokens = plan(
            "SELECT e.payload FROM chats c JOIN turns t ON t.chat_id = c.id \
             JOIN events e ON e.turn_id = t.id AND e.kind = 'turn_ended' \
             WHERE c.project_id = ?1 AND c.deleted = 0",
        );
        assert!(tokens.contains("events_turn_ended"), "{tokens}");
        let lines = plan(
            "SELECT e.lines FROM chats c JOIN line_edits e ON e.chat_id = c.id \
             WHERE c.project_id = ?1 AND c.deleted = 0",
        );
        assert!(lines.contains("line_edits_chat"), "{lines}");
    }
}
