use std::{fs, io, path::{Path, PathBuf}};

/// IDs and export stems are portable file components, even on Unix.
pub(crate) fn validate(stem: &str) -> Result<(), String> {
    let device = stem.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    if stem.trim().is_empty()
        || stem.ends_with(['.', ' '])
        || stem.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
        || matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || (device.starts_with("COM") || device.starts_with("LPT"))
            && device[3..].chars().count() == 1
            && device.ends_with(|c: char| c.is_ascii_digit() || "¹²³".contains(c))
    {
        return Err("Expected a single portable file name".into());
    }
    Ok(())
}

pub(crate) fn file(dir: &Path, stem: &str, suffix: &str) -> Result<PathBuf, String> {
    validate(stem)?;
    let path = dir.join(format!("{stem}{suffix}"));
    match fs::symlink_metadata(&path) {
        Ok(meta) if !meta.is_file() => Err("Expected a regular file".into()),
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(path),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_portable_single_components() {
        for bad in ["", ".", "..", "one/two", "one\\two", "A:B", "NUL", "com1.txt", "name."] {
            assert!(validate(bad).is_err(), "{bad:?}");
        }
        for good in ["sprite-001", "demo.v2", "星 01", "complete"] {
            assert!(validate(good).is_ok());
        }
    }

    #[test]
    fn accepts_regular_files_but_rejects_links_and_directories() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        let path = file(&root, "sky", ".preset.json").unwrap();
        fs::write(&path, b"{}").unwrap();
        assert_eq!(file(&root, "sky", ".preset.json").unwrap(), path);
        fs::create_dir(root.join("dir.png")).unwrap();
        assert!(file(&root, "dir", ".png").is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&path, root.join("link.png")).unwrap();
            assert!(file(&root, "link", ".png").is_err());
        }
        fs::remove_dir_all(root).unwrap();
    }
}
