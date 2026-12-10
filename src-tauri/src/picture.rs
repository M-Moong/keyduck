//! The user's own face picture: one small PNG in the app's data folder, its placement in the settings table.
//! The chosen file itself is decoded and shrunk in the web view, whose process is separate from the one that
//! counts; only the resulting PNG gets here, and it is checked again.

use std::path::Path;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::image::Image;

use crate::db;

const FILE: &str = "picture.png";
const KEY: &str = "picture";
const MAX_SIDE: u32 = 768;
const MAX_BYTES: usize = 4 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Placed {
    /// Changes with every new picture, so a window knows when to read the file again.
    id: u64,
    zoom: f64,
    x: f64,
    y: f64,
}

pub fn load(conn: &Connection) -> rusqlite::Result<Option<Placed>> {
    Ok(db::get_setting(conn, KEY)?.and_then(|v| {
        let mut parts = v.split(' ');
        Some(Placed {
            id: parts.next()?.parse().ok()?,
            zoom: parts.next()?.parse().ok()?,
            x: parts.next()?.parse().ok()?,
            y: parts.next()?.parse().ok()?,
        })
    }))
}

fn store(conn: &Connection, p: &Placed) -> rusqlite::Result<()> {
    let within = |v: f64, lo: f64, hi: f64| if v.is_finite() { v.clamp(lo, hi) } else { lo.max(0.0) };
    let (zoom, x, y) = (within(p.zoom, 0.5, 3.0), within(p.x, -0.5, 0.5), within(p.y, -0.5, 0.5));
    db::set_setting(conn, KEY, &format!("{} {zoom} {x} {y}", p.id))
}

/// Moves the saved picture. Does nothing when `p` is about a picture that has been replaced or removed since.
pub fn place(conn: &Connection, p: &Placed) -> rusqlite::Result<()> {
    match load(conn)? {
        Some(now) if now.id == p.id => store(conn, p),
        _ => Ok(()),
    }
}

fn check(png: &[u8]) -> Result<(), String> {
    if png.len() > MAX_BYTES {
        return Err("picture is too large".into());
    }
    // The size is read from the header first, so a small file cannot unpack into a huge picture.
    let side = |at: usize| {
        png.get(at..at + 4)
            .map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    };
    match (side(16), side(20)) {
        (Some(w @ 1..=MAX_SIDE), Some(h @ 1..=MAX_SIDE)) => {
            let image = Image::from_bytes(png).map_err(|e| e.to_string())?;
            if (image.width(), image.height()) == (w, h) {
                Ok(())
            } else {
                Err("not a PNG picture".into())
            }
        }
        _ => Err("not a small PNG picture".into()),
    }
}

pub fn save(conn: &Connection, dir: &Path, png: &[u8]) -> Result<(), String> {
    check(png)?;
    // Renamed into place, so a failed write never leaves half a picture.
    let part = dir.join("picture.part");
    std::fs::write(&part, png)
        .and_then(|_| std::fs::rename(&part, dir.join(FILE)))
        .map_err(|e| e.to_string())?;
    let id = chrono::Utc::now().timestamp_millis() as u64;
    store(
        conn,
        &Placed {
            id,
            zoom: 1.0,
            x: 0.0,
            y: 0.0,
        },
    )
    .map_err(|e| e.to_string())
}

pub fn remove(conn: &Connection, dir: &Path) -> Result<(), String> {
    conn.execute("DELETE FROM settings WHERE key = ?1", [KEY])
        .map_err(|e| e.to_string())?;
    match std::fs::remove_file(dir.join(FILE)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

pub fn read(dir: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(dir.join(FILE)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = include_bytes!("../icons/32x32.png");

    #[test]
    fn saves_places_and_removes_a_picture() {
        let dir = std::env::temp_dir().join(format!("keyduck-picture-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let conn = db::open(":memory:").unwrap();
        assert_eq!(load(&conn).unwrap(), None);
        save(&conn, &dir, PNG).unwrap();
        assert_eq!(read(&dir).unwrap(), PNG);
        let first = load(&conn).unwrap().unwrap();
        place(
            &conn,
            &Placed {
                zoom: 9.0,
                x: -0.25,
                y: f64::NAN,
                ..first.clone()
            },
        )
        .unwrap();
        assert_eq!(
            load(&conn).unwrap(),
            Some(Placed {
                zoom: 3.0,
                x: -0.25,
                y: 0.0,
                ..first.clone()
            })
        );
        // A late move of another picture changes nothing.
        place(
            &conn,
            &Placed {
                id: first.id + 1,
                ..first.clone()
            },
        )
        .unwrap();
        assert_eq!(load(&conn).unwrap().unwrap().zoom, 3.0);
        remove(&conn, &dir).unwrap();
        remove(&conn, &dir).unwrap();
        assert_eq!(load(&conn).unwrap(), None);
        assert!(read(&dir).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuses_anything_but_a_small_png() {
        assert!(check(PNG).is_ok());
        assert!(check(b"<svg xmlns='http://www.w3.org/2000/svg'/>").is_err());
        assert!(check(&PNG[..40]).is_err());
        let mut huge = PNG.to_vec();
        huge[16..20].copy_from_slice(&60_000u32.to_be_bytes());
        assert!(check(&huge).is_err());
        assert!(check(&vec![0; MAX_BYTES + 1]).is_err());
    }
}
