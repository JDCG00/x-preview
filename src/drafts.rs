use std::fmt;
use std::fs;
use std::io;
use std::path::Path;

#[derive(Debug)]
pub enum DraftError {
    InvalidName,
    NotFound,
    Io(io::Error),
}

impl fmt::Display for DraftError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DraftError::InvalidName => write!(f, "invalid draft name"),
            DraftError::NotFound => write!(f, "draft not found"),
            DraftError::Io(err) => write!(f, "i/o error: {err}"),
        }
    }
}

impl From<io::Error> for DraftError {
    fn from(err: io::Error) -> Self {
        if err.kind() == io::ErrorKind::NotFound {
            DraftError::NotFound
        } else {
            DraftError::Io(err)
        }
    }
}

/// Validates draft filenames to block path traversal and non-Markdown files.
pub fn is_valid_draft_name(name: &str) -> bool {
    if name.len() < 4 || name.len() > 100 || !name.ends_with(".md") {
        return false;
    }
    let stem = &name[..name.len() - 3];
    if stem.is_empty() {
        return false;
    }
    stem.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Lists valid Markdown drafts in `dir` sorted alphabetically.
pub fn list_drafts(dir: &Path) -> io::Result<Vec<String>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut names = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        if let Some(name) = entry.file_name().to_str() {
            if is_valid_draft_name(name) {
                names.push(name.to_string());
            }
        }
    }
    names.sort();
    Ok(names)
}

pub fn read_draft(dir: &Path, name: &str) -> Result<String, DraftError> {
    if !is_valid_draft_name(name) {
        return Err(DraftError::InvalidName);
    }
    Ok(fs::read_to_string(dir.join(name))?)
}

pub fn write_draft(dir: &Path, name: &str, content: &str) -> Result<(), DraftError> {
    if !is_valid_draft_name(name) {
        return Err(DraftError::InvalidName);
    }
    fs::create_dir_all(dir)?;
    fs::write(dir.join(name), content)?;
    Ok(())
}

pub fn delete_draft(dir: &Path, name: &str) -> Result<(), DraftError> {
    if !is_valid_draft_name(name) {
        return Err(DraftError::InvalidName);
    }
    fs::remove_file(dir.join(name))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system time")
            .as_nanos();
        std::env::temp_dir().join(format!("x_preview_{label}_{}_{}", std::process::id(), nanos))
    }

    #[test]
    fn test_valid_and_invalid_draft_names() {
        assert!(is_valid_draft_name("ok-1_2.md"));
        assert!(is_valid_draft_name("a.md"));
        assert!(!is_valid_draft_name("../secret.md"));
        assert!(!is_valid_draft_name("a/b.md"));
        assert!(!is_valid_draft_name("a\\b.md"));
        assert!(!is_valid_draft_name(".md"));
        assert!(!is_valid_draft_name(".env.md"));
        assert!(!is_valid_draft_name("notes.txt"));
        assert!(!is_valid_draft_name("with space.md"));
    }

    #[test]
    fn test_draft_crud_lifecycle() {
        let dir = unique_temp_dir("crud");
        assert!(list_drafts(&dir).expect("missing dir returns empty").is_empty());

        write_draft(&dir, "beta.md", "segundo").expect("write beta");
        write_draft(&dir, "alpha.md", "primero").expect("write alpha");

        let listed = list_drafts(&dir).expect("list drafts");
        assert_eq!(listed, vec!["alpha.md", "beta.md"]);

        let content = read_draft(&dir, "alpha.md").expect("read alpha");
        assert_eq!(content, "primero");

        delete_draft(&dir, "alpha.md").expect("delete alpha");
        assert!(matches!(read_draft(&dir, "alpha.md"), Err(DraftError::NotFound)));

        let _ = fs::remove_dir_all(&dir);
    }
}
