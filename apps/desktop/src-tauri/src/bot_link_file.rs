//! A bot link's address kept in a file, for an assistant on this computer (Hermes) that starts
//! Ghost's helper as `ghost --ghost-bot-helper --link-file <file>` (bot_helper.rs).
//!
//! The address works like a password. An assistant that takes an MCP server as a command and its
//! arguments keeps both in its own settings, so an address passed there, or in an environment
//! variable written beside it, ends up in a file Ghost does not control. Naming a file instead
//! leaves the address in Ghost's data folder, readable by this account only (mode 0600 in a
//! 0700 folder on Unix; on Windows the data folder is in the account's own app data), and gives
//! two more things: removing the link removes the file, and renewing the link rewrites it, so the
//! assistant keeps working with nothing changed on its side.
//!
//! The file is `<data folder>/links/<link id>.link`, the address and a newline. The id is checked
//! before it names a file, so nothing here can write outside that folder.

use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

const FOLDER: &str = "links";
const SUFFIX: &str = ".link";

/// The longest address kept or read. One is about 150 bytes.
pub const MAX_ADDRESS: usize = 2048;

/// A link id or a token: unpadded base64url, as `ghost_remote` makes them.
fn word(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 128
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// Whether `address` is the address of the bot link `id`: an https address, on one line, whose
/// last part is `<id>.<token>`.
pub fn is_address_of(id: &str, address: &str) -> bool {
    word(id)
        && address.len() <= MAX_ADDRESS
        && address.starts_with("https://")
        && !address
            .bytes()
            .any(|byte| byte.is_ascii_whitespace() || byte.is_ascii_control())
        && address
            .rsplit('/')
            .next()
            .and_then(|last| last.split_once('.'))
            .is_some_and(|(link, token)| link == id && word(token) && token.len() >= 16)
}

/// Where the link `id` keeps its address under the data folder, or nothing for an id that could
/// name anything but a file of its own there.
pub fn path(data: &Path, id: &str) -> Option<PathBuf> {
    word(id).then(|| data.join(FOLDER).join(format!("{id}{SUFFIX}")))
}

fn refused(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, what.to_owned())
}

/// Keeps `address` as the link's file, replacing what it held, and returns the file. The new
/// bytes are written beside it and renamed over it, so a helper reading at that moment sees the
/// old address or the new one, never half of one.
pub fn keep(data: &Path, id: &str, address: &str) -> io::Result<PathBuf> {
    if !is_address_of(id, address) {
        return Err(refused("That is not this bot link's address."));
    }
    let file = path(data, id).ok_or_else(|| refused("That is not a bot link."))?;
    let folder = data.join(FOLDER);
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(&folder)?;
    let partial = folder.join(format!("{id}{SUFFIX}.new"));
    let _ = std::fs::remove_file(&partial);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let written = options
        .open(&partial)
        .and_then(|mut new| {
            new.write_all(address.as_bytes())?;
            new.write_all(b"\n")?;
            new.sync_all()
        })
        .and_then(|()| std::fs::rename(&partial, &file));
    if let Err(error) = written {
        let _ = std::fs::remove_file(&partial);
        return Err(error);
    }
    Ok(file)
}

/// The renewed link's new address, kept only if the link had a file: an assistant that was never
/// set up through one gets none.
pub fn renew(data: &Path, id: &str, address: &str) -> io::Result<()> {
    match path(data, id) {
        Some(file) if file.is_file() => keep(data, id, address).map(|_| ()),
        _ => Ok(()),
    }
}

/// Removes the link's file, if it had one.
pub fn forget(data: &Path, id: &str) {
    if let Some(file) = path(data, id) {
        let _ = std::fs::remove_file(file);
    }
}

/// The address a link file holds, as the helper reads it at every call. A file that is missing,
/// empty or longer than an address says so in words for the assistant's owner.
pub fn read(file: &Path) -> Result<String, String> {
    let gone = || {
        "This bot link's file is gone: the link was removed in Ghost. Make a new link in Ghost: Settings, Remote access.".to_owned()
    };
    let mut bytes = Vec::new();
    std::fs::File::open(file)
        .map_err(|_| gone())?
        .take(MAX_ADDRESS as u64 + 2)
        .read_to_end(&mut bytes)
        .map_err(|_| gone())?;
    let text = String::from_utf8(bytes).map_err(|_| gone())?;
    let address = text.trim();
    if address.is_empty() || address.len() > MAX_ADDRESS {
        return Err(gone());
    }
    Ok(address.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A link id and an address shaped like `ghost_remote`'s, built here so no test file holds
    /// anything that reads like a real token.
    fn link() -> (String, String) {
        let id = "b".repeat(11);
        let token = "t".repeat(43);
        let address = format!("https://onghost.dev/api/remote/v1/mcp/host/{id}.{token}");
        (id, address)
    }

    #[test]
    fn only_the_links_own_address_is_taken() {
        let (id, address) = link();
        assert!(is_address_of(&id, &address));
        assert!(!is_address_of("other", &address), "another link's");
        assert!(!is_address_of(
            &id,
            &address.replacen("https://", "http://", 1)
        ));
        assert!(!is_address_of(&id, &format!("{address}\nsecond line")));
        assert!(!is_address_of(&id, &format!("{address} trailing")));
        assert!(!is_address_of(&id, &format!("https://x/{id}.short")));
        assert!(!is_address_of(&id, &format!("https://x/{id}")), "no token");
        assert!(!is_address_of(
            &id,
            &format!("https://x/{id}.{}", "t".repeat(MAX_ADDRESS))
        ));
        // An id is a name, never a path.
        for id in ["", "..", "a/b", r"a\b", "a.b", "a b", &"x".repeat(129)] {
            assert_eq!(path(Path::new("/data"), id), None, "{id:?}");
            assert!(!is_address_of(
                id,
                &format!("https://x/{id}.{}", "t".repeat(43))
            ));
        }
    }

    #[test]
    fn a_link_keeps_renews_and_forgets_its_file() {
        let data = tempfile::tempdir().expect("a folder");
        let (id, address) = link();
        // Renewing a link that never had a file makes none.
        renew(data.path(), &id, &address).expect("nothing to do");
        assert!(!data.path().join("links").exists());
        let file = keep(data.path(), &id, &address).expect("kept");
        assert_eq!(file, data.path().join("links").join(format!("{id}.link")));
        assert_eq!(read(&file).as_deref(), Ok(address.as_str()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |path: &Path| std::fs::metadata(path).expect("there").permissions().mode();
            assert_eq!(mode(&file) & 0o777, 0o600);
            assert_eq!(mode(&data.path().join("links")) & 0o777, 0o700);
        }
        // A renewed link's file holds the new address; a wrong one changes nothing.
        let renewed = address.replace(&"t".repeat(43), &"n".repeat(43));
        renew(data.path(), &id, &renewed).expect("renewed");
        assert_eq!(read(&file).as_deref(), Ok(renewed.as_str()));
        assert!(keep(data.path(), &id, "https://elsewhere.test/x").is_err());
        assert_eq!(read(&file).as_deref(), Ok(renewed.as_str()));
        assert!(
            !data
                .path()
                .join("links")
                .join(format!("{id}.link.new"))
                .exists(),
            "nothing is left beside it"
        );
        forget(data.path(), &id);
        assert!(read(&file).is_err_and(|text| text.contains("removed in Ghost")));
        forget(data.path(), &id);
        forget(data.path(), "../outside");
    }

    #[test]
    fn a_file_that_holds_no_address_is_refused_in_words() {
        let data = tempfile::tempdir().expect("a folder");
        let file = data.path().join("x.link");
        std::fs::write(&file, "  \n").expect("written");
        assert!(read(&file).is_err());
        std::fs::write(&file, "y".repeat(MAX_ADDRESS + 1)).expect("written");
        assert!(read(&file).is_err());
        std::fs::write(&file, "  https://x/a.b  \r\n").expect("written");
        assert_eq!(read(&file).as_deref(), Ok("https://x/a.b"));
    }
}
