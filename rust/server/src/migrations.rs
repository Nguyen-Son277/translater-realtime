//! The SQL is taken from running the original Alembic upgrades on empty SQLite.
//! Each script includes Alembic's revision update. Never infer a DB's version.
use anyhow::{Result, bail};
use rusqlite::Connection;
const STEPS: [&str; 7] = [
    include_str!("migrations/0002.sql"),
    include_str!("migrations/0003.sql"),
    include_str!("migrations/0004.sql"),
    include_str!("migrations/0005.sql"),
    include_str!("migrations/0006.sql"),
    include_str!("migrations/0007.sql"),
    include_str!("migrations/0008.sql"),
];
pub fn upgrade(db: &mut Connection) -> Result<()> {
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let tables: i64 = tx.query_row(
        "SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        [],
        |r| r.get(0),
    )?;
    if tables == 0 {
        tx.execute_batch(include_str!("schema.sql"))?
    } else {
        let mut st = tx.prepare("SELECT version_num FROM alembic_version")?;
        let versions = st
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        drop(st);
        let [rev] = versions.as_slice() else {
            bail!("Expected one Alembic schema revision")
        };
        let Some(n) = (1..=8).find(|n| format!("{n:04}") == *rev) else {
            bail!("Unsupported database revision: {rev}")
        };
        for sql in &STEPS[n - 1..] {
            tx.execute_batch(sql)?
        }
    }
    tx.commit()?;
    Ok(())
}
