//! Per-hour totals in local SQLite. Daily numbers are sums over a day's hourly rows.

use std::collections::BTreeMap;
use std::path::Path;

use chrono::{DateTime, Local, Timelike};
use rusqlite::{params, Connection, OptionalExtension, Result};

use crate::stats::{Delta, KeyTally, KEY_CODES};

pub fn open(path: impl AsRef<Path>) -> Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS hourly (
            date TEXT NOT NULL,
            hour INTEGER NOT NULL,
            keys INTEGER NOT NULL,
            left_clicks INTEGER NOT NULL,
            right_clicks INTEGER NOT NULL,
            middle_clicks INTEGER NOT NULL,
            move_px REAL NOT NULL,
            PRIMARY KEY (date, hour)
        );
        CREATE TABLE IF NOT EXISTS key_daily (
            date TEXT NOT NULL,
            key TEXT NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (date, key)
        );
        CREATE TABLE IF NOT EXISTS key_hourly (
            date TEXT NOT NULL,
            hour INTEGER NOT NULL,
            key TEXT NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (date, hour, key)
        );
        CREATE TABLE IF NOT EXISTS day_meta (
            date TEXT PRIMARY KEY,
            tracking_since TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS hit_daily (
            date TEXT NOT NULL,
            kind TEXT NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (date, kind)
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );",
    )?;
    let has_column = |name: &str| -> Result<bool> {
        conn.query_row(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('hourly') WHERE name = ?1",
            [name],
            |r| r.get(0),
        )
    };
    // Databases from before wheel counting lack the column; ADD COLUMN keeps their rows, which read as 0 turns.
    if !has_column("wheel_turns")? {
        conn.execute_batch("ALTER TABLE hourly ADD COLUMN wheel_turns REAL NOT NULL DEFAULT 0;")?;
    }
    // Presses saved before per-key hourly counts existed are marked, so their hours are never shown as fully ranked.
    // One transaction: a crash cannot leave the column added but the old rows unmarked.
    if !has_column("unranked_keys")? {
        conn.execute_batch(
            "BEGIN;
             ALTER TABLE hourly ADD COLUMN unranked_keys INTEGER NOT NULL DEFAULT 0;
             UPDATE hourly SET unranked_keys = keys;
             COMMIT;",
        )?;
    }
    Ok(conn)
}

/// Keeps the first start of the day: later starts on the same date do nothing.
pub fn record_start(conn: &Connection, date: &str, since: &str) -> Result<()> {
    conn.execute(
        "INSERT OR IGNORE INTO day_meta (date, tracking_since) VALUES (?1, ?2)",
        params![date, since],
    )?;
    Ok(())
}

pub fn tracking_since(conn: &Connection, date: &str) -> Result<Option<String>> {
    conn.query_row("SELECT tracking_since FROM day_meta WHERE date = ?1", [date], |r| {
        r.get(0)
    })
    .optional()
}

/// ISO 8601 with the local offset, e.g. 2026-12-07T09:21:41+09:00.
pub fn local_iso(t: DateTime<Local>) -> String {
    t.format("%Y-%m-%dT%H:%M:%S%:z").to_string()
}

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>> {
    let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
    let mut rows = stmt.query([key])?;
    match rows.next()? {
        Some(r) => Ok(Some(r.get(0)?)),
        None => Ok(None),
    }
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

/// Local (date "YYYY-MM-DD", hour 0-23) right now.
pub fn local_now() -> (String, u32) {
    let now = Local::now();
    (now.format("%Y-%m-%d").to_string(), now.hour())
}

pub fn add(conn: &Connection, date: &str, hour: u32, d: &Delta) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO hourly (date, hour, keys, left_clicks, right_clicks, middle_clicks, move_px, wheel_turns)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT (date, hour) DO UPDATE SET
            keys = keys + excluded.keys,
            left_clicks = left_clicks + excluded.left_clicks,
            right_clicks = right_clicks + excluded.right_clicks,
            middle_clicks = middle_clicks + excluded.middle_clicks,
            move_px = move_px + excluded.move_px,
            wheel_turns = wheel_turns + excluded.wheel_turns",
        params![
            date,
            hour,
            d.keys as i64,
            d.left as i64,
            d.right as i64,
            d.middle as i64,
            d.move_px,
            d.wheel_turns
        ],
    )?;
    for (i, n) in d.by_key.0.iter().enumerate().filter(|(_, n)| **n > 0) {
        tx.execute(
            "INSERT INTO key_daily (date, key, count) VALUES (?1, ?2, ?3)
             ON CONFLICT (date, key) DO UPDATE SET count = count + excluded.count",
            params![date, KEY_CODES[i], *n as i64],
        )?;
        tx.execute(
            "INSERT INTO key_hourly (date, hour, key, count) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (date, hour, key) DO UPDATE SET count = count + excluded.count",
            params![date, hour, KEY_CODES[i], *n as i64],
        )?;
    }
    tx.commit()
}

/// (hour, key, count) for a day.
pub fn day_hour_keys(conn: &Connection, date: &str) -> Result<Vec<(u32, String, u64)>> {
    let mut stmt = conn.prepare("SELECT hour, key, count FROM key_hourly WHERE date = ?1")?;
    let rows = stmt.query_map([date], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? as u64)))?;
    rows.collect()
}

/// (hour, presses saved before per-key hourly counts existed) for a day.
pub fn day_unranked(conn: &Connection, date: &str) -> Result<Vec<(u32, u64)>> {
    let mut stmt = conn.prepare("SELECT hour, unranked_keys FROM hourly WHERE date = ?1")?;
    let rows = stmt.query_map([date], |r| Ok((r.get(0)?, r.get::<_, i64>(1)? as u64)))?;
    rows.collect()
}

/// Per-key totals for a day. Only names and counts per day and hour are kept, never order or exact times.
pub fn day_keys(conn: &Connection, date: &str) -> Result<Vec<(String, u64)>> {
    let mut stmt = conn.prepare("SELECT key, count FROM key_daily WHERE date = ?1")?;
    let rows = stmt.query_map([date], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64)))?;
    rows.collect()
}

pub fn day_rows(conn: &Connection, date: &str) -> Result<Vec<(u32, Delta)>> {
    let mut stmt = conn.prepare(
        "SELECT hour, keys, left_clicks, right_clicks, middle_clicks, move_px, wheel_turns
         FROM hourly WHERE date = ?1 ORDER BY hour",
    )?;
    let rows = stmt.query_map([date], |r| {
        Ok((
            r.get::<_, u32>(0)?,
            Delta {
                by_key: KeyTally::default(),
                keys: r.get::<_, i64>(1)? as u64,
                left: r.get::<_, i64>(2)? as u64,
                right: r.get::<_, i64>(3)? as u64,
                middle: r.get::<_, i64>(4)? as u64,
                move_px: r.get(5)?,
                wheel_turns: r.get(6)?,
            },
        ))
    })?;
    rows.collect()
}

/// What the character's hit records count: each is a number of times, except "combo", which keeps the longest.
// "hand" is the palm: records of the bare hand carry on under it. Old "fist" rows stay, but none are added.
// "healed" is a finished round of first aid, "hospital" a finished visit by ambulance.
pub const HIT_KINDS: [&str; 11] = [
    "hit", "crit", "ko", "pet", "hand", "hammer", "cap", "rubber", "plunger", "healed", "hospital",
];

/// One hit or pat: every name in `kinds` goes up by one.
pub fn add_hit(conn: &Connection, date: &str, kinds: &[String], combo: u32) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    for kind in kinds.iter().filter(|k| HIT_KINDS.contains(&k.as_str())) {
        tx.execute(
            "INSERT INTO hit_daily (date, kind, count) VALUES (?1, ?2, 1)
             ON CONFLICT (date, kind) DO UPDATE SET count = count + 1",
            params![date, kind],
        )?;
    }
    if combo > 0 {
        tx.execute(
            "INSERT INTO hit_daily (date, kind, count) VALUES (?1, 'combo', ?2)
             ON CONFLICT (date, kind) DO UPDATE SET count = max(count, excluded.count)",
            params![date, combo],
        )?;
    }
    tx.commit()
}

/// A full rage gauge: "boom" or "tired". Returns how many of either the day has had, this one included.
pub fn add_blow(conn: &Connection, date: &str, kind: &str) -> Result<u64> {
    conn.execute(
        "INSERT INTO hit_daily (date, kind, count) VALUES (?1, ?2, 1)
         ON CONFLICT (date, kind) DO UPDATE SET count = count + 1",
        params![date, kind],
    )?;
    conn.query_row(
        "SELECT SUM(count) FROM hit_daily WHERE date = ?1 AND kind IN ('boom', 'tired')",
        [date],
        |r| r.get::<_, i64>(0).map(|n| n as u64),
    )
}

/// Hit records of one day, or of all days with `None`.
pub fn hit_counts(conn: &Connection, date: Option<&str>) -> Result<BTreeMap<String, u64>> {
    let mut stmt = conn.prepare(
        "SELECT kind, CASE kind WHEN 'combo' THEN MAX(count) ELSE SUM(count) END
         FROM hit_daily WHERE ?1 IS NULL OR date = ?1 GROUP BY kind",
    )?;
    let rows = stmt.query_map([date], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64)))?;
    rows.collect()
}

/// Keys ever counted: the saved hours, and what clearing records has taken out of them. The hats go by it.
pub fn total_keys(conn: &Connection) -> Result<u64> {
    conn.query_row(
        "SELECT COALESCE((SELECT value FROM settings WHERE key = 'keys_cleared'), 0)
              + COALESCE((SELECT SUM(keys) FROM hourly), 0)",
        [],
        |r| r.get::<_, i64>(0).map(|n| n as u64),
    )
}

/// Deletes the counts and hit records of one day, or of all days with `None`. Settings stay, and `total_keys` does
/// not fall.
pub fn clear(conn: &Connection, date: Option<&str>) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO settings (key, value)
         SELECT 'keys_cleared',
                COALESCE((SELECT value FROM settings WHERE key = 'keys_cleared'), 0) + COALESCE(SUM(keys), 0)
         FROM hourly WHERE ?1 IS NULL OR date = ?1
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [date],
    )?;
    for table in ["hourly", "key_daily", "key_hourly", "day_meta", "hit_daily"] {
        tx.execute(&format!("DELETE FROM {table} WHERE ?1 IS NULL OR date = ?1"), [date])?;
    }
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stats::key_index;

    #[test]
    fn clear_removes_one_day_or_everything_and_keeps_settings() {
        let conn = open(":memory:").unwrap();
        let mut d = Delta {
            keys: 1,
            ..Default::default()
        };
        d.by_key.0[key_index("Space").unwrap()] = 1;
        for date in ["2026-12-07", "2026-12-08"] {
            add(&conn, date, 9, &d).unwrap();
            record_start(&conn, date, "x").unwrap();
            add_hit(&conn, date, &["hit".to_string()], 1).unwrap();
        }
        set_setting(&conn, "language", "ko").unwrap();
        let has = |date: &str| {
            [
                !day_rows(&conn, date).unwrap().is_empty(),
                !day_keys(&conn, date).unwrap().is_empty(),
                !day_hour_keys(&conn, date).unwrap().is_empty(),
                tracking_since(&conn, date).unwrap().is_some(),
                !hit_counts(&conn, Some(date)).unwrap().is_empty(),
            ]
        };
        assert_eq!(total_keys(&conn).unwrap(), 2);
        clear(&conn, Some("2026-12-08")).unwrap();
        assert_eq!(total_keys(&conn).unwrap(), 2);
        assert_eq!(has("2026-12-08"), [false; 5]);
        assert_eq!(has("2026-12-07"), [true; 5]);
        clear(&conn, None).unwrap();
        clear(&conn, None).unwrap();
        assert_eq!(total_keys(&conn).unwrap(), 2);
        assert_eq!(has("2026-12-07"), [false; 5]);
        assert_eq!(get_setting(&conn, "language").unwrap().as_deref(), Some("ko"));
    }

    #[test]
    fn key_totals_survive_restart_and_split_by_day() {
        let path = std::env::temp_dir().join(format!("desktrace-keys-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let mut d = Delta {
            keys: 3,
            ..Default::default()
        };
        d.by_key.0[key_index("Space").unwrap()] = 2;
        d.by_key.0[key_index("KeyA").unwrap()] = 1;
        {
            let conn = open(&path).unwrap();
            add(&conn, "2026-12-07", 9, &d).unwrap();
            add(
                &conn,
                "2026-12-08",
                0,
                &Delta {
                    keys: 1,
                    ..Default::default()
                },
            )
            .unwrap();
        }
        let conn = open(&path).unwrap();
        let mut keys = day_keys(&conn, "2026-12-07").unwrap();
        keys.sort();
        assert_eq!(keys, vec![("KeyA".to_string(), 1), ("Space".to_string(), 2)]);
        assert!(day_keys(&conn, "2026-12-09").unwrap().is_empty());
        drop(conn);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn migration_keeps_old_rows_and_adds_key_table() {
        let path = std::env::temp_dir().join(format!("desktrace-keymig-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            // Schema from before per-key counting: no key_daily table.
            let old = Connection::open(&path).unwrap();
            old.execute_batch(
                "CREATE TABLE hourly (date TEXT NOT NULL, hour INTEGER NOT NULL, keys INTEGER NOT NULL,
                    left_clicks INTEGER NOT NULL, right_clicks INTEGER NOT NULL, middle_clicks INTEGER NOT NULL,
                    move_px REAL NOT NULL, wheel_turns REAL NOT NULL DEFAULT 0, PRIMARY KEY (date, hour));
                 INSERT INTO hourly VALUES ('2026-12-07', 9, 5, 0, 0, 0, 0, 0);",
            )
            .unwrap();
        }
        let conn = open(&path).unwrap();
        assert_eq!(day_rows(&conn, "2026-12-07").unwrap()[0].1.keys, 5);
        assert!(day_keys(&conn, "2026-12-07").unwrap().is_empty()); // earlier presses are not ranked
        drop(conn);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn upgrade_keeps_data_and_marks_old_hours_as_unranked() {
        let old_path = std::env::temp_dir().join(format!("desktrace-hourold-{}.sqlite", std::process::id()));
        let path = old_path.with_extension("copy");
        let _ = std::fs::remove_file(&old_path);
        {
            // The schema shipped before per-key hourly counts, with data in it.
            let old = Connection::open(&old_path).unwrap();
            old.execute_batch(
                "CREATE TABLE hourly (date TEXT NOT NULL, hour INTEGER NOT NULL, keys INTEGER NOT NULL,
                    left_clicks INTEGER NOT NULL, right_clicks INTEGER NOT NULL, middle_clicks INTEGER NOT NULL,
                    move_px REAL NOT NULL, wheel_turns REAL NOT NULL DEFAULT 0, PRIMARY KEY (date, hour));
                 CREATE TABLE key_daily (date TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (date, key));
                 INSERT INTO hourly VALUES ('2026-12-07', 9, 5, 1, 0, 0, 2.0, 0.5);
                 INSERT INTO hourly VALUES ('2026-12-07', 14, 7, 0, 0, 0, 0, 0);
                 INSERT INTO key_daily VALUES ('2026-12-07', 'Space', 12);",
            )
            .unwrap();
        }
        std::fs::copy(&old_path, &path).unwrap();
        let mut d = Delta {
            keys: 2,
            ..Default::default()
        };
        d.by_key.0[key_index("Space").unwrap()] = 2;
        {
            let conn = open(&path).unwrap();
            assert!(day_hour_keys(&conn, "2026-12-07").unwrap().is_empty());
            add(&conn, "2026-12-07", 14, &d).unwrap(); // the upgrade hour
            add(&conn, "2026-12-07", 15, &d).unwrap();
        }
        let conn = open(&path).unwrap(); // a second launch must not mark the new presses
        assert_eq!(
            day_unranked(&conn, "2026-12-07").unwrap(),
            vec![(9, 5), (14, 7), (15, 0)]
        );
        assert_eq!(day_keys(&conn, "2026-12-07").unwrap(), vec![("Space".to_string(), 16)]);
        let first = &day_rows(&conn, "2026-12-07").unwrap()[0].1;
        assert_eq!(
            (first.keys, first.left, first.move_px, first.wheel_turns),
            (5, 1, 2.0, 0.5)
        );
        drop(conn);
        let _ = std::fs::remove_file(&old_path);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn records_from_before_input_languages_keep_their_name_beside_new_ones() {
        let conn = open(":memory:").unwrap();
        conn.execute_batch(
            "INSERT INTO key_daily VALUES ('2026-12-07', 'KeyD', 5);
             INSERT INTO key_hourly VALUES ('2026-12-07', 9, 'KeyD', 5);",
        )
        .unwrap();
        let mut d = Delta {
            keys: 3,
            ..Default::default()
        };
        d.by_key.0[key_index("KeyD.ko").unwrap()] = 2;
        d.by_key.0[key_index("KeyD.en").unwrap()] = 1;
        add(&conn, "2026-12-07", 9, &d).unwrap();
        let mut keys = day_keys(&conn, "2026-12-07").unwrap();
        keys.sort();
        let expected = [("KeyD", 5), ("KeyD.en", 1), ("KeyD.ko", 2)];
        assert_eq!(keys, expected.map(|(k, n)| (k.to_string(), n)));
        assert_eq!(day_hour_keys(&conn, "2026-12-07").unwrap().len(), 3);
    }

    #[test]
    fn hour_and_midnight_boundaries_keep_rankings_apart() {
        let conn = open(":memory:").unwrap();
        let mut d = Delta {
            keys: 1,
            ..Default::default()
        };
        d.by_key.0[key_index("KeyA").unwrap()] = 1;
        for (date, hour) in [
            ("2026-12-07", 9),
            ("2026-12-07", 10),
            ("2026-12-07", 23),
            ("2026-12-08", 0),
        ] {
            add(&conn, date, hour, &d).unwrap();
        }
        let hours = |date| {
            let mut h: Vec<u32> = day_hour_keys(&conn, date).unwrap().iter().map(|r| r.0).collect();
            h.sort();
            h
        };
        assert_eq!(hours("2026-12-07"), vec![9, 10, 23]);
        assert_eq!(hours("2026-12-08"), vec![0]);
        assert!(day_hour_keys(&conn, "2026-12-07").unwrap().iter().all(|r| r.2 == 1));
    }

    #[test]
    fn tracking_since_keeps_first_start_and_is_null_until_started() {
        let conn = open(":memory:").unwrap();
        assert_eq!(tracking_since(&conn, "2026-12-07").unwrap(), None);
        record_start(&conn, "2026-12-07", "2026-12-07T09:00:00+09:00").unwrap();
        record_start(&conn, "2026-12-07", "2026-12-07T14:00:00+09:00").unwrap();
        assert_eq!(
            tracking_since(&conn, "2026-12-07").unwrap().as_deref(),
            Some("2026-12-07T09:00:00+09:00")
        );
        assert_eq!(tracking_since(&conn, "2026-12-08").unwrap(), None);
    }

    #[test]
    fn hit_records_start_empty_beside_old_data_and_keep_the_best_combo() {
        let path = std::env::temp_dir().join(format!("desktrace-hits-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            // A 1.0.0 database: everything but the hit table, with counts in it.
            let old = open(&path).unwrap();
            old.execute_batch("DROP TABLE hit_daily;").unwrap();
            add(
                &old,
                "2026-12-07",
                9,
                &Delta {
                    keys: 5,
                    ..Default::default()
                },
            )
            .unwrap();
        }
        let names = |kinds: &[&str]| kinds.iter().map(|k| k.to_string()).collect::<Vec<_>>();
        {
            let conn = open(&path).unwrap();
            assert!(hit_counts(&conn, None).unwrap().is_empty());
            add_hit(&conn, "2026-12-07", &names(&["hit", "hammer", "crit"]), 7).unwrap();
            add_hit(&conn, "2026-12-08", &names(&["hit", "hand", "nonsense"]), 3).unwrap();
            add_hit(&conn, "2026-12-08", &names(&["pet"]), 0).unwrap();
            add_hit(&conn, "2026-12-08", &names(&["hit", "fist"]), 1).unwrap(); // the fist is gone: only "hit"
            conn.execute("INSERT INTO hit_daily VALUES ('2026-12-06', 'fist', 4)", [])
                .unwrap();
        }
        let conn = open(&path).unwrap();
        assert_eq!(day_rows(&conn, "2026-12-07").unwrap()[0].1.keys, 5);
        let total = hit_counts(&conn, None).unwrap();
        // The bare hand's old records stay under "hand", which is the palm now; the removed fist's rows are kept.
        assert_eq!(
            (total["hit"], total["combo"], total["pet"], total["hammer"]),
            (3, 7, 1, 1)
        );
        assert_eq!((total["hand"], total["fist"]), (1, 4));
        assert!(!total.contains_key("nonsense"));
        let today = hit_counts(&conn, Some("2026-12-08")).unwrap();
        assert_eq!((today["hit"], today["combo"]), (2, 3));
        assert!(!today.contains_key("crit"));
        drop(conn);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn blows_are_counted_by_day_beside_the_hit_records() {
        let conn = open(":memory:").unwrap();
        add_hit(&conn, "2026-12-07", &["hit".to_string()], 4).unwrap();
        assert_eq!(add_blow(&conn, "2026-12-07", "boom").unwrap(), 1);
        assert_eq!(add_blow(&conn, "2026-12-07", "tired").unwrap(), 2);
        assert_eq!(add_blow(&conn, "2026-12-07", "boom").unwrap(), 3);
        add_hit(&conn, "2026-12-07", &["hospital".into()], 0).unwrap();
        assert_eq!(add_blow(&conn, "2026-12-08", "tired").unwrap(), 1);
        let total = hit_counts(&conn, None).unwrap();
        assert_eq!(
            (
                total["boom"],
                total["tired"],
                total["hospital"],
                total["hit"],
                total["combo"]
            ),
            (2, 2, 1, 1, 4)
        );
    }

    #[test]
    fn first_aid_rounds_are_counted_beside_the_hits() {
        let conn = open(":memory:").unwrap();
        add_hit(&conn, "2026-12-07", &["healed".into()], 0).unwrap();
        add_hit(&conn, "2026-12-08", &["healed".into(), "bogus".into()], 0).unwrap();
        let day = hit_counts(&conn, Some("2026-12-08")).unwrap();
        assert_eq!(
            (
                day["healed"],
                hit_counts(&conn, None).unwrap()["healed"],
                day.contains_key("bogus")
            ),
            (1, 2, false)
        );
    }

    #[test]
    fn migration_adds_wheel_column_and_keeps_old_rows() {
        let path = std::env::temp_dir().join(format!("desktrace-migration-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            // The schema the app shipped before wheel counting, with one real row.
            let old = Connection::open(&path).unwrap();
            old.execute_batch(
                "CREATE TABLE hourly (date TEXT NOT NULL, hour INTEGER NOT NULL, keys INTEGER NOT NULL,
                    left_clicks INTEGER NOT NULL, right_clicks INTEGER NOT NULL, middle_clicks INTEGER NOT NULL,
                    move_px REAL NOT NULL, PRIMARY KEY (date, hour));
                 INSERT INTO hourly VALUES ('2026-12-07', 9, 5, 3, 0, 0, 4705.0);",
            )
            .unwrap();
        }
        let conn = open(&path).unwrap();
        let rows = day_rows(&conn, "2026-12-07").unwrap();
        assert_eq!((rows[0].1.keys, rows[0].1.left, rows[0].1.move_px), (5, 3, 4705.0));
        assert_eq!(rows[0].1.wheel_turns, 0.0);
        add(
            &conn,
            "2026-12-07",
            9,
            &Delta {
                wheel_turns: 1.5,
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(day_rows(&conn, "2026-12-07").unwrap()[0].1.wheel_turns, 1.5);
        drop(conn);
        // Opening again must not fail or re-add the column.
        assert!(open(&path).is_ok());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn add_accumulates_same_hour_and_keeps_days_separate() {
        let conn = open(":memory:").unwrap();
        let d = Delta {
            keys: 2,
            left: 1,
            move_px: 1.5,
            ..Default::default()
        };
        add(&conn, "2026-01-01", 10, &d).unwrap();
        add(&conn, "2026-01-01", 10, &d).unwrap();
        add(&conn, "2026-01-02", 10, &d).unwrap();

        let rows = day_rows(&conn, "2026-01-01").unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].0, 10);
        assert_eq!(rows[0].1.keys, 4);
        assert_eq!(rows[0].1.left, 2);
        assert!((rows[0].1.move_px - 3.0).abs() < 1e-9);
        assert_eq!(day_rows(&conn, "2026-01-02").unwrap().len(), 1);
    }
}
