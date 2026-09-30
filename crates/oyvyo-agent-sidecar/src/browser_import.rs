use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const MAX_IMPORTED_ROWS: usize = 10_000;
const MAX_FIELD_BYTES: usize = 16 * 1024;
const WINDOWS_EPOCH_OFFSET_US: i64 = 11_644_473_600_000_000;

pub fn read_browser_profile(browser: &str, profile_path: &str) -> Result<Value, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .ok_or_else(|| "user home directory is unavailable".to_string())?;
    read_browser_profile_under(browser, Path::new(profile_path), &home)
}

fn read_browser_profile_under(
    browser: &str,
    profile_path: &Path,
    home: &Path,
) -> Result<Value, String> {
    if !matches!(
        browser.to_ascii_lowercase().as_str(),
        "chrome" | "edge" | "opera" | "brave" | "firefox"
    ) {
        return Err("unsupported browser import source".into());
    }
    let home = home
        .canonicalize()
        .map_err(|_| "user home directory is unavailable".to_string())?;
    let profile = profile_path
        .canonicalize()
        .map_err(|_| "browser profile path is unavailable".to_string())?;
    if !profile.starts_with(&home) || !profile.is_dir() {
        return Err("browser profile is outside the current user's home directory".into());
    }

    let is_firefox = browser.eq_ignore_ascii_case("firefox");
    let database_name = if is_firefox {
        "places.sqlite"
    } else {
        "History"
    };
    let path = profile.join(database_name);
    let resolved = path
        .canonicalize()
        .map_err(|_| "browser profile database is unavailable".to_string())?;
    if !resolved.starts_with(&profile) || !resolved.is_file() {
        return Err("browser profile database resolves outside its profile".into());
    }
    let connection = Connection::open_with_flags(&resolved, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| "browser profile database could not be opened read-only".to_string())?;
    connection
        .busy_timeout(std::time::Duration::from_secs(3))
        .map_err(|_| "browser profile database is busy".to_string())?;

    let (bookmarks, history) = if is_firefox {
        (read_firefox_bookmarks(&connection)?, Vec::new())
    } else {
        (Vec::new(), read_chromium_history(&connection)?)
    };
    Ok(json!({ "bookmarks": bookmarks, "history": history }))
}

fn read_firefox_bookmarks(connection: &Connection) -> Result<Vec<Value>, String> {
    let mut statement = connection.prepare(
        "SELECT b.title, p.url, b.dateAdded FROM moz_bookmarks b LEFT JOIN moz_places p ON b.fk = p.id WHERE b.type = 1 AND p.url IS NOT NULL ORDER BY b.id LIMIT ?1",
    ).map_err(|_| "Firefox bookmark database has an unsupported schema".to_string())?;
    let rows = statement
        .query_map([MAX_IMPORTED_ROWS as i64], |row| {
            Ok((
                row.get::<_, Option<String>>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<i64>>(2)?,
            ))
        })
        .map_err(|_| "Firefox bookmarks could not be read".to_string())?;
    let mut bookmarks = Vec::new();
    for row in rows {
        let (title, url, date_added) =
            row.map_err(|_| "Firefox bookmark row is invalid".to_string())?;
        validate_import_field(&url)?;
        if let Some(title) = &title {
            validate_import_field(title)?;
        }
        bookmarks.push(json!({
            "title": title.filter(|value| !value.trim().is_empty()).unwrap_or_else(|| "Untitled".into()),
            "url": url,
            "dateAdded": date_added.filter(|time| *time > 0).map(|time| time / 1000),
        }));
    }
    Ok(bookmarks)
}

fn read_chromium_history(connection: &Connection) -> Result<Vec<Value>, String> {
    let mut statement = connection.prepare(
        "SELECT url, title, visit_count, last_visit_time FROM urls ORDER BY last_visit_time DESC LIMIT ?1",
    ).map_err(|_| "Chromium history database has an unsupported schema".to_string())?;
    let rows = statement
        .query_map([MAX_IMPORTED_ROWS as i64], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<i64>>(2)?,
                row.get::<_, Option<i64>>(3)?,
            ))
        })
        .map_err(|_| "Chromium history could not be read".to_string())?;
    let mut history = Vec::new();
    for row in rows {
        let (url, title, visit_count, last_visit_time) =
            row.map_err(|_| "Chromium history row is invalid".to_string())?;
        validate_import_field(&url)?;
        if let Some(title) = &title {
            validate_import_field(title)?;
        }
        let visit_time = last_visit_time.unwrap_or_default();
        let unix_time = if visit_time > WINDOWS_EPOCH_OFFSET_US {
            (visit_time - WINDOWS_EPOCH_OFFSET_US) / 1000
        } else {
            0
        };
        history.push(json!({
            "title": title.unwrap_or_default(),
            "url": url,
            "visitCount": visit_count.unwrap_or_default().max(0),
            "lastVisitTime": unix_time,
        }));
    }
    Ok(history)
}

fn validate_import_field(value: &str) -> Result<(), String> {
    if value.len() > MAX_FIELD_BYTES {
        return Err("browser import row exceeds the field size limit".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_chromium_history_read_only_under_the_user_home() {
        let root = std::env::temp_dir().join(format!("oyvyo-chrome-import-{}", std::process::id()));
        let profile = root.join("Chrome/Default");
        std::fs::create_dir_all(&profile).unwrap();
        let database = Connection::open(profile.join("History")).unwrap();
        database.execute_batch("CREATE TABLE urls (url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER);") .unwrap();
        database
            .execute(
                "INSERT INTO urls VALUES (?1,?2,?3,?4)",
                (
                    "https://example.test/",
                    "Example",
                    4_i64,
                    WINDOWS_EPOCH_OFFSET_US + 123_000_000,
                ),
            )
            .unwrap();
        drop(database);

        let result = read_browser_profile_under("chrome", &profile, &root).unwrap();
        assert_eq!(result["history"][0]["title"], "Example");
        assert_eq!(result["history"][0]["visitCount"], 4);
        assert_eq!(result["history"][0]["lastVisitTime"], 123_000);
        assert!(result["bookmarks"].as_array().unwrap().is_empty());
        let read_only =
            Connection::open_with_flags(profile.join("History"), OpenFlags::SQLITE_OPEN_READ_ONLY)
                .unwrap();
        assert!(read_only
            .execute(
                "INSERT INTO urls (url) VALUES ('https://write.example/')",
                []
            )
            .is_err());
        drop(read_only);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reads_firefox_bookmarks_and_rejects_profiles_outside_home() {
        let root =
            std::env::temp_dir().join(format!("oyvyo-firefox-import-{}", std::process::id()));
        let profile = root.join("Firefox/abcd.default");
        std::fs::create_dir_all(&profile).unwrap();
        let database = Connection::open(profile.join("places.sqlite")).unwrap();
        database.execute_batch("CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url TEXT); CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, fk INTEGER, type INTEGER, title TEXT, dateAdded INTEGER); INSERT INTO moz_places VALUES (1,'https://bookmark.example/'); INSERT INTO moz_bookmarks VALUES (1,1,1,'Imported',1234000);").unwrap();
        drop(database);
        let result = read_browser_profile_under("firefox", &profile, &root).unwrap();
        assert_eq!(result["bookmarks"][0]["title"], "Imported");
        assert_eq!(result["bookmarks"][0]["dateAdded"], 1234);

        let outside =
            std::env::temp_dir().join(format!("oyvyo-outside-profile-{}", std::process::id()));
        std::fs::create_dir_all(&outside).unwrap();
        assert!(read_browser_profile_under("chrome", &outside, &root)
            .unwrap_err()
            .contains("outside"));
        std::fs::remove_dir_all(root).unwrap();
        std::fs::remove_dir_all(outside).unwrap();
    }
}
