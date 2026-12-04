//! A checked gzip-compressed tar archive, unpacked by the same rules as [`crate::unzip`]: nothing
//! lands outside its folder, not by its own path and not through a link, and no more than the
//! caller's limit is written. Node.js publishes its macOS and Linux builds this way.

use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use crate::unzip::{BAD, PATH_LEAVES, UnzipError, make_links, make_runnable};

/// An entry's path as plain parts below the archive's top, or `None` when it is absolute or
/// climbs. `./` parts are dropped; the archive's own top (`./`) is the empty path.
fn enclosed(path: &Path) -> Option<PathBuf> {
    let mut inside = PathBuf::new();
    for part in path.components() {
        match part {
            Component::Normal(name) => inside.push(name),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(inside)
}

/// Unpacks a checked `.tar.gz` into the empty folder `into`, writing at most `limit` bytes. Files
/// and folders are written first, links afterwards and then resolved for real, exactly as
/// [`crate::unzip`] does. Hard links, devices and other special entries are refused: an archive
/// Ghost pins holds none.
///
/// It blocks: call it from a thread that may.
pub fn untar_gz(archive: &Path, into: &Path, limit: u64) -> Result<(), UnzipError> {
    let bad = |_| UnzipError::Archive(BAD);
    std::fs::create_dir_all(into)?;
    let file = std::io::BufReader::new(std::fs::File::open(archive)?);
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
    let mut written = 0u64;
    let mut links: Vec<(PathBuf, String)> = Vec::new();
    for entry in tar.entries().map_err(bad)? {
        let mut entry = entry.map_err(bad)?;
        let kind = entry.header().entry_type();
        // Extended headers describe the next entry (the tar crate has already applied them) or
        // the archive as a whole; neither is written.
        if kind.is_pax_global_extensions()
            || kind.is_pax_local_extensions()
            || kind.is_gnu_longname()
            || kind.is_gnu_longlink()
        {
            continue;
        }
        let path = entry.path().map_err(bad)?.into_owned();
        let relative = enclosed(&path).ok_or(UnzipError::Archive(PATH_LEAVES))?;
        let target = into.join(&relative);
        if kind.is_dir() {
            std::fs::create_dir_all(&target)?;
            continue;
        }
        if relative.as_os_str().is_empty() {
            return Err(UnzipError::Archive(BAD));
        }
        if kind.is_symlink() {
            let link = entry
                .link_name()
                .map_err(bad)?
                .ok_or(UnzipError::Archive(BAD))?;
            let link = link.to_str().ok_or(UnzipError::Archive(BAD))?.to_owned();
            links.push((relative, link));
            continue;
        }
        if !(kind.is_file() || kind.is_contiguous()) {
            return Err(UnzipError::Archive(BAD));
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let declared = entry.size();
        if declared > limit.saturating_sub(written) {
            return Err(UnzipError::TooLarge);
        }
        let mode = entry.header().mode().ok();
        // `create_new`: a second entry of the same name never overwrites the first.
        let mut out = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)?;
        let copied = std::io::copy(
            &mut entry.by_ref().take(declared.saturating_add(1)),
            &mut out,
        )?;
        written = written.saturating_add(copied);
        if copied != declared {
            return Err(UnzipError::Archive(BAD));
        }
        out.flush()?;
        drop(out);
        make_runnable(&target, mode)?;
    }
    make_links(into, &links)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A `.tar.gz` built here, entry by entry, with raw headers so that dishonest ones can be made.
    fn archive(folder: &Path, build: impl FnOnce(&mut tar::Builder<Vec<u8>>)) -> PathBuf {
        let mut builder = tar::Builder::new(Vec::new());
        build(&mut builder);
        let tar = builder.into_inner().unwrap();
        let path = folder.join("archive.tar.gz");
        let mut gz = flate2::write::GzEncoder::new(
            std::fs::File::create(&path).unwrap(),
            flate2::Compression::fast(),
        );
        gz.write_all(&tar).unwrap();
        gz.finish().unwrap();
        path
    }

    fn file(builder: &mut tar::Builder<Vec<u8>>, path: &str, mode: u32, content: &[u8]) {
        let mut header = tar::Header::new_gnu();
        header.set_entry_type(tar::EntryType::Regular);
        header.set_size(content.len() as u64);
        header.set_mode(mode);
        // `set_path` refuses `..`; the raw name field takes anything, as a hostile archive would.
        let name = &mut header.as_old_mut().name;
        name[..path.len()].copy_from_slice(path.as_bytes());
        header.set_cksum();
        builder.append(&header, content).unwrap();
    }

    fn special(builder: &mut tar::Builder<Vec<u8>>, kind: tar::EntryType, path: &str, link: &str) {
        let mut header = tar::Header::new_gnu();
        header.set_entry_type(kind);
        header.set_size(0);
        header.set_mode(0o755);
        header.set_path(path).unwrap();
        if !link.is_empty() {
            header.set_link_name(link).unwrap();
        }
        header.set_cksum();
        builder.append(&header, std::io::empty()).unwrap();
    }

    #[test]
    fn a_node_shaped_archive_unpacks_with_its_modes_and_links() {
        let folder = tempfile::tempdir().unwrap();
        let tgz = archive(folder.path(), |builder| {
            special(builder, tar::EntryType::Directory, "node-v1/", "");
            file(builder, "node-v1/bin/node", 0o755, b"#!fake node");
            file(
                builder,
                "node-v1/lib/node_modules/npm/bin/npm-cli.js",
                0o644,
                b"// npm",
            );
            special(
                builder,
                tar::EntryType::Symlink,
                "node-v1/bin/npm",
                "../lib/node_modules/npm/bin/npm-cli.js",
            );
        });
        let into = folder.path().join("out");
        untar_gz(&tgz, &into, 1 << 20).unwrap();
        assert_eq!(
            std::fs::read(into.join("node-v1/bin/node")).unwrap(),
            b"#!fake node"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(into.join("node-v1/bin/node"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o755);
            assert_eq!(
                std::fs::read(into.join("node-v1/bin/npm")).unwrap(),
                b"// npm",
                "the link leads to the file inside"
            );
        }
    }

    #[test]
    fn a_path_that_climbs_out_is_refused() {
        let folder = tempfile::tempdir().unwrap();
        let tgz = archive(folder.path(), |builder| {
            file(builder, "../escaped", 0o644, b"x");
        });
        let refused = untar_gz(&tgz, &folder.path().join("out"), 1 << 20).unwrap_err();
        assert_eq!(
            refused.to_string(),
            "The downloaded archive holds a path that leaves its folder."
        );
        assert!(!folder.path().join("escaped").exists());
    }

    #[test]
    fn more_than_the_limit_is_refused() {
        let folder = tempfile::tempdir().unwrap();
        let tgz = archive(folder.path(), |builder| {
            file(builder, "big", 0o644, &[7u8; 4096]);
        });
        assert!(matches!(
            untar_gz(&tgz, &folder.path().join("out"), 4095),
            Err(UnzipError::TooLarge)
        ));
        untar_gz(&tgz, &folder.path().join("fits"), 4096).unwrap();
    }

    #[test]
    fn hard_links_and_devices_are_refused() {
        for kind in [
            tar::EntryType::Link,
            tar::EntryType::Char,
            tar::EntryType::Fifo,
        ] {
            let folder = tempfile::tempdir().unwrap();
            let tgz = archive(folder.path(), |builder| {
                file(builder, "real", 0o644, b"x");
                special(builder, kind, "other", "real");
            });
            assert!(
                untar_gz(&tgz, &folder.path().join("out"), 1 << 20).is_err(),
                "{kind:?}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_leaves_the_folder_fails_the_whole_unpack() {
        let folder = tempfile::tempdir().unwrap();
        let tgz = archive(folder.path(), |builder| {
            special(builder, tar::EntryType::Symlink, "out", "../");
        });
        let refused = untar_gz(&tgz, &folder.path().join("out"), 1 << 20).unwrap_err();
        assert_eq!(
            refused.to_string(),
            "The downloaded archive holds a link that leaves its folder."
        );
    }

    #[test]
    fn something_that_is_not_an_archive_says_so() {
        let folder = tempfile::tempdir().unwrap();
        let not = folder.path().join("not.tar.gz");
        std::fs::write(&not, b"this is not gzip").unwrap();
        let refused = untar_gz(&not, &folder.path().join("out"), 1 << 20).unwrap_err();
        assert_eq!(
            refused.to_string(),
            "The downloaded archive could not be unpacked."
        );
    }

    #[test]
    fn only_plain_parts_stay_inside() {
        assert_eq!(enclosed(Path::new("./a/./b")), Some(PathBuf::from("a/b")));
        assert_eq!(enclosed(Path::new("./")), Some(PathBuf::new()));
        assert_eq!(enclosed(Path::new("a/../b")), None);
        assert_eq!(enclosed(Path::new("/etc/passwd")), None);
    }
}
