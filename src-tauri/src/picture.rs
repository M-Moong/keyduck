//! The user's own keycap character: one small PNG (their photo, cut out or not) in the app's data folder, and how
//! the sticker is made of it in the settings table.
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
    /// The character is worn; off keeps it saved while a normal character is shown.
    on: bool,
    /// The oval of the photo that the sticker keeps: centre and radii, as shares of its width and height.
    /// None for a picture saved by 1.4 or older; the page works it out of `zoom`, `x` and `y`.
    #[serde(default)]
    region: Option<[f64; 4]>,
    /// Body colour as #rrggbb; empty is taken from the photo.
    #[serde(default)]
    color: String,
    /// "pointy", "floppy" or "none"; empty follows the chosen character.
    #[serde(default)]
    ears: String,
    zoom: f64,
    x: f64,
    y: f64,
}

impl Placed {
    fn new(id: u64, zoom: f64, x: f64, y: f64) -> Self {
        Placed {
            id,
            on: true,
            region: None,
            color: String::new(),
            ears: String::new(),
            zoom,
            x,
            y,
        }
    }
}

pub fn load(conn: &Connection) -> rusqlite::Result<Option<Placed>> {
    Ok(db::get_setting(conn, KEY)?.and_then(|v| {
        if let Ok(p) = serde_json::from_str(&v) {
            return Some(p);
        }
        // As 1.4 and older wrote it.
        let mut parts = v.split(' ');
        Some(Placed::new(
            parts.next()?.parse().ok()?,
            parts.next()?.parse().ok()?,
            parts.next()?.parse().ok()?,
            parts.next()?.parse().ok()?,
        ))
    }))
}

/// The extra ("bow" or "sprout") a keycap picture was wearing before there were hats; empty when none was being worn.
pub fn worn_extra(conn: &Connection) -> rusqlite::Result<String> {
    let saved = db::get_setting(conn, KEY)?.unwrap_or_default();
    let v: serde_json::Value = serde_json::from_str(&saved).unwrap_or_default();
    Ok(match v["deco"].as_str() {
        Some(extra @ ("bow" | "sprout")) if v["on"] == true => extra.into(),
        _ => String::new(),
    })
}

fn store(conn: &Connection, p: &Placed) -> rusqlite::Result<()> {
    let within = |v: f64, lo: f64, hi: f64| if v.is_finite() { v.clamp(lo, hi) } else { lo.max(0.0) };
    let hex = |c: &str| c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit());
    let one_of = |v: &str, all: &[&str]| if all.contains(&v) { v.to_string() } else { String::new() };
    let kept = Placed {
        id: p.id,
        on: p.on,
        region: p.region.map(|r| r.map(|v| within(v, -1.0, 2.0))),
        color: if hex(&p.color) { p.color.clone() } else { String::new() },
        ears: one_of(&p.ears, &["pointy", "floppy", "none"]),
        zoom: within(p.zoom, 0.5, 3.0),
        x: within(p.x, -0.5, 0.5),
        y: within(p.y, -0.5, 0.5),
    };
    db::set_setting(conn, KEY, &serde_json::to_string(&kept).unwrap())
}

/// Moves the saved picture. Does nothing when `p` is about a picture that has been replaced or removed since.
pub fn place(conn: &Connection, p: &Placed) -> rusqlite::Result<()> {
    match load(conn)? {
        Some(now) if now.id == p.id => store(conn, p),
        _ => Ok(()),
    }
}

/// Width and height of `png`, if it is a PNG small enough to keep.
pub fn check(png: &[u8]) -> Result<(u32, u32), String> {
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
                Ok((w, h))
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
    store(conn, &Placed::new(id, 1.0, 0.0, 0.0)).map_err(|e| e.to_string())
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
    fn keeps_a_picture_saved_by_an_older_version() {
        let conn = db::open(":memory:").unwrap();
        db::set_setting(&conn, KEY, "17 1.5 0.1 -0.2").unwrap();
        let old = load(&conn).unwrap().unwrap();
        assert_eq!(old, Placed::new(17, 1.5, 0.1, -0.2));
        // What the page then makes of it is kept, and nonsense is not.
        let made = Placed {
            region: Some([0.5, 0.4, 0.3, f64::NAN]),
            color: "#c49a6c".into(),
            ears: "floppy".into(),
            ..old
        };
        place(&conn, &made).unwrap();
        let now = load(&conn).unwrap().unwrap();
        assert_eq!(now.region, Some([0.5, 0.4, 0.3, 0.0]));
        assert_eq!((now.color.as_str(), now.ears.as_str()), ("#c49a6c", "floppy"));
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
