//! Start/stop lifecycle. Input events accumulate in `pending` and are flushed to SQLite every few seconds.

use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use rusqlite::Connection;

use crate::{db, input, stats::Delta};

const FLUSH_EVERY: Duration = Duration::from_secs(5);

pub struct Tracker {
    listener: input::Listener,
    flusher_stop: mpsc::Sender<()>,
    flusher: JoinHandle<()>,
}

pub fn start(db: Arc<Mutex<Connection>>, pending: Arc<Mutex<Delta>>) -> Result<Tracker, String> {
    let listener = input::start(pending.clone())?;
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let flusher = std::thread::spawn(move || loop {
        let stopping = !matches!(stop_rx.recv_timeout(FLUSH_EVERY), Err(RecvTimeoutError::Timeout));
        flush(&pending, &db);
        if stopping {
            break;
        }
    });
    Ok(Tracker { listener, flusher_stop: stop_tx, flusher })
}

impl Tracker {
    pub fn stop(self) {
        let Tracker { listener, flusher_stop, flusher } = self;
        listener.stop();
        // Dropping the sender wakes the flusher for one last flush, then it exits.
        drop(flusher_stop);
        let _ = flusher.join();
    }
}

/// Lock order is pending, then db. Holding pending across the write keeps readers from seeing a gap.
fn flush(pending: &Mutex<Delta>, db: &Mutex<Connection>) {
    let mut pending = pending.lock().unwrap();
    if pending.is_empty() {
        return;
    }
    let (date, hour) = db::local_now();
    let delta = *pending;
    match db::add(&db.lock().unwrap(), &date, hour, &delta) {
        Ok(()) => *pending = Delta::default(),
        Err(e) => eprintln!("failed to save counts, keeping them for next flush: {e}"),
    }
}
