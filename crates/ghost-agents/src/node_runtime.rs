//! Ghost's own Node.js, fetched only when this computer has no usable one.
//!
//! Several agents are npm packages that Node runs (Codex, Pi, Grok Build, the ACP adapters), and
//! npm itself is a Node program. When the Node first on `PATH` is missing, older than
//! [`FLOOR`], or has no readable npm beside it, Ghost downloads one pinned Node.js LTS build from
//! nodejs.org, checks it against the size and SHA-256 pinned below, and unpacks it under
//! `<data>/runtime/node/v<version>`. From then on every resolved environment puts that Node first
//! on `PATH`, with npm's global prefix in `<data>/runtime/npm` so packages survive a new pin
//! ([`env_finish`]). A computer whose own Node is good enough never sees any of this.
//!
//! Only Ghost writes under `<data>/runtime`. Nothing there runs before the archive's size and
//! digest match the pin, which is a constant of the build: a download that does not match is
//! deleted and nothing is installed.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use futures::FutureExt;
use ghost_fetch::{Digest, DownloadError, Pin, Progress};
use ghost_process::{
    EnvFinish, EnvKey, EnvMap, EnvSource, LeftoverRegistry, ResolvedEnv, find_exe, find_program,
    spawn::{HelperEnv, HelperSpec, run_helper},
};

/// The pinned release: Node.js 24 "Krypton", an LTS line supported until April 2028, which
/// every agent Ghost installs declares support for.
pub const VERSION: &str = "24.23.0";

/// The oldest Node Ghost runs agents with. Pi 1.7.0 declares `node >=22.19.0`, the highest floor
/// among the packages Ghost installs (checked on registry.npmjs.org, 4 December 2026: Claude Code
/// 2.1.310 `>=22.0.0`, the Claude ACP adapter 0.95.0 `>=22`, Grok Build 1.0.97 `>=20`, Codex
/// 0.162.1 `>=16`; OpenCode 1.19.4 and the Codex ACP adapter 2.2.2 declare none).
pub const FLOOR: (u32, u32, u32) = (22, 19, 0);

/// [`FLOOR`] as people read it.
pub const FLOOR_TEXT: &str = "22.19";

/// Where the archives come from. Redirects may not leave it.
const HOSTS: [&str; 1] = ["nodejs.org"];

/// Unpacked, a Node build is about 200 MB; anything far past that is not one.
const UNPACK_LIMIT: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Zip,
    TarGz,
}

/// One platform's archive: its file in `https://nodejs.org/dist/v<VERSION>/`, its size in bytes
/// and its SHA-256.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Release {
    /// `std::env::consts::OS`.
    pub os: &'static str,
    /// `std::env::consts::ARCH`.
    pub arch: &'static str,
    pub file: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    pub format: Format,
}

impl Release {
    pub fn url(&self) -> String {
        format!("https://nodejs.org/dist/v{VERSION}/{}", self.file)
    }

    /// The archive's one top folder: its file name without the extension.
    pub fn top(&self) -> &'static str {
        self.file
            .strip_suffix(".zip")
            .or_else(|| self.file.strip_suffix(".tar.gz"))
            .unwrap_or(self.file)
    }

    pub fn windows(&self) -> bool {
        self.os == "windows"
    }
}

// The digests are the lines of https://nodejs.org/dist/v24.23.0/SHASUMS256.txt for these files,
// and the sizes the Content-Length nodejs.org serves them with, both read on 4 December 2026. The
// Windows x64 and Linux x64 archives were downloaded and hashed again to the same values. Linux
// takes the .tar.gz nodejs.org also publishes rather than the .tar.xz, so no xz decoder is needed.
const WINDOWS_X64: Release = Release {
    os: "windows",
    arch: "x86_64",
    file: "node-v24.23.0-win-x64.zip",
    size: 37_837_704,
    sha256: "7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772",
    format: Format::Zip,
};
const WINDOWS_ARM64: Release = Release {
    os: "windows",
    arch: "aarch64",
    file: "node-v24.23.0-win-arm64.zip",
    size: 33_988_768,
    sha256: "aae1d7736df4a9ba8d29aa4e15690b067f3444d19c1988ffddc9edfa7e9fc348",
    format: Format::Zip,
};
const MACOS_X64: Release = Release {
    os: "macos",
    arch: "x86_64",
    file: "node-v24.23.0-darwin-x64.tar.gz",
    size: 54_567_909,
    sha256: "fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666",
    format: Format::TarGz,
};
const MACOS_ARM64: Release = Release {
    os: "macos",
    arch: "aarch64",
    file: "node-v24.23.0-darwin-arm64.tar.gz",
    size: 53_173_205,
    sha256: "fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6",
    format: Format::TarGz,
};
const LINUX_X64: Release = Release {
    os: "linux",
    arch: "x86_64",
    file: "node-v24.23.0-linux-x64.tar.gz",
    size: 58_497_812,
    sha256: "87245483164e626bcc267117435d5642609c53df37a26cc51d9545cc9956b49a",
    format: Format::TarGz,
};
const LINUX_ARM64: Release = Release {
    os: "linux",
    arch: "aarch64",
    file: "node-v24.23.0-linux-arm64.tar.gz",
    size: 58_175_392,
    sha256: "bf65da170e4379961830989f2ae8e56cc537797ff836568da955ea66a267a7fd",
    format: Format::TarGz,
};

/// Every platform's archive, for the tests that hold the pins to their form.
pub const RELEASES: [Release; 6] = [
    WINDOWS_X64,
    WINDOWS_ARM64,
    MACOS_X64,
    MACOS_ARM64,
    LINUX_X64,
    LINUX_ARM64,
];

/// The archive for `os` and `arch`, or `None` where Ghost pins none.
pub fn release_for(os: &str, arch: &str) -> Option<&'static Release> {
    RELEASES
        .iter()
        .find(|release| release.os == os && release.arch == arch)
}

/// The archive for this computer.
pub fn release() -> Option<&'static Release> {
    release_for(std::env::consts::OS, std::env::consts::ARCH)
}

/// Where the pinned Node is unpacked: `<runtime>/node/v<VERSION>`.
pub fn folder(runtime: &Path) -> PathBuf {
    runtime.join("node").join(format!("v{VERSION}"))
}

/// npm's global prefix while Ghost's Node is in use: `<runtime>/npm`, beside the Node versions so
/// that an installed agent outlives a new pin.
pub fn npm_prefix(runtime: &Path) -> PathBuf {
    runtime.join("npm")
}

/// Where a Node folder (or an npm prefix) keeps its programs: the folder itself on Windows,
/// `bin` elsewhere.
pub fn bin_dir(folder: &Path, windows: bool) -> PathBuf {
    if windows {
        folder.to_owned()
    } else {
        folder.join("bin")
    }
}

/// The `node` executable in a Node folder.
pub fn program_in(folder: &Path, windows: bool) -> PathBuf {
    if windows {
        folder.join("node.exe")
    } else {
        folder.join("bin").join("node")
    }
}

/// Ghost's Node folder, when the pinned build is unpacked there.
pub fn installed(runtime: &Path) -> Option<PathBuf> {
    let release = release()?;
    let folder = folder(runtime);
    program_in(&folder, release.windows())
        .is_file()
        .then_some(folder)
}

/// The version `node --version` prints (`v22.19.0`), as numbers.
pub fn parse_version(printed: &str) -> Option<(u32, u32, u32)> {
    let line = printed
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())?;
    let line = line.strip_prefix('v').unwrap_or(line);
    let mut parts = line.splitn(3, '.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    // A pre-release or build suffix (`22.19.0-nightly…`) is not part of the number.
    let patch = parts
        .next()?
        .split(|c: char| !c.is_ascii_digit())
        .next()?
        .parse()
        .ok()?;
    Some((major, minor, patch))
}

pub fn meets_floor(version: (u32, u32, u32)) -> bool {
    version >= FLOOR
}

/// Puts Ghost's Node and its npm prefix first on `PATH` and points npm's global prefix at
/// `<runtime>/npm`, so `node`, `npm` and every agent npm installed there are found before
/// anything else of the same name.
pub fn put_first(vars: &mut EnvMap, runtime: &Path, node_folder: &Path, windows: bool) {
    let prefix = npm_prefix(runtime);
    let first = [bin_dir(&prefix, windows), bin_dir(node_folder, windows)];
    let path_key = EnvKey::from("PATH");
    let same = |a: &Path, b: &Path| {
        if windows {
            a.as_os_str().eq_ignore_ascii_case(b.as_os_str())
        } else {
            a == b
        }
    };
    let rest: Vec<PathBuf> = vars
        .get(&path_key)
        .map(|path| std::env::split_paths(path).collect())
        .unwrap_or_default();
    let dirs: Vec<PathBuf> = first
        .iter()
        .cloned()
        .chain(
            rest.into_iter()
                .filter(|dir| !first.iter().any(|ours| same(ours, dir))),
        )
        .collect();
    if let Ok(path) = std::env::join_paths(&dirs) {
        vars.insert(path_key, path);
    }
    // One spelling only: npm reads `npm_config_*` in any case.
    vars.retain(|key, _| {
        !key.as_os_str()
            .to_str()
            .is_some_and(|name| name.eq_ignore_ascii_case("npm_config_prefix"))
    });
    vars.insert(EnvKey::from("NPM_CONFIG_PREFIX"), prefix.into_os_string());
}

/// What `node --version` says, or `None` when it does not answer like Node in ten seconds.
async fn version_of(
    node: &Path,
    vars: &EnvMap,
    registry: &LeftoverRegistry,
) -> Option<(u32, u32, u32)> {
    let output = run_helper(
        registry,
        HelperSpec {
            program: node.to_owned(),
            args: vec!["--version".into()],
            cwd: std::env::temp_dir(),
            env: HelperEnv::Resolved(Arc::new(ResolvedEnv {
                vars: vars.clone(),
                source: EnvSource::Fallback {
                    reason: "checking Node.js".into(),
                },
                warnings: Vec::new(),
                resolved_at_ms: 0,
            })),
            set: Vec::new(),
            new_session: false,
            timeout: std::time::Duration::from_secs(10),
            max_stdout: 256,
        },
    )
    .await
    .ok()?;
    if output.timed_out || output.exit.and_then(|exit| exit.code) != Some(0) {
        return None;
    }
    parse_version(&String::from_utf8_lossy(&output.stdout))
}

/// Whether the Node first on `PATH` is at least [`FLOOR`] and has an npm Ghost can read beside
/// it on `PATH`: what npm installs and the adapters need.
pub async fn usable(vars: &EnvMap, registry: &LeftoverRegistry) -> bool {
    let Some(node) = find_exe("node", vars) else {
        return false;
    };
    if !version_of(&node, vars, registry)
        .await
        .is_some_and(meets_floor)
    {
        return false;
    }
    let Some(npm) = find_program("npm", vars) else {
        return false;
    };
    tokio::task::spawn_blocking(move || crate::installer::npm_entry(&npm).is_some())
        .await
        .unwrap_or(false)
}

/// The last step of every environment resolution (see `EnvResolverConfig::finish`): when
/// Ghost's Node is unpacked and the computer's own is not usable, Ghost's goes first. Otherwise
/// agents npm installed with Ghost's Node stay findable after everything else on `PATH`, run by
/// the computer's own Node once it has a good one. When Ghost's is not unpacked no Node runs.
pub fn env_finish(runtime: PathBuf, registry: Arc<LeftoverRegistry>) -> EnvFinish {
    Arc::new(move |vars| {
        let runtime = runtime.clone();
        let registry = Arc::clone(&registry);
        async move { finish(&runtime, &registry, vars).await }.boxed()
    })
}

async fn finish(runtime: &Path, registry: &LeftoverRegistry, mut vars: EnvMap) -> EnvMap {
    let Some(release) = release() else {
        return vars;
    };
    if let Some(folder) = installed(runtime)
        && !usable(&vars, registry).await
    {
        put_first(&mut vars, runtime, &folder, release.windows());
        return vars;
    }
    let installed_agents = bin_dir(&npm_prefix(runtime), release.windows());
    if installed_agents.is_dir() {
        put_last(&mut vars, &installed_agents, release.windows());
    }
    vars
}

/// Adds `dir` at the end of `PATH` unless it is there already.
fn put_last(vars: &mut EnvMap, dir: &Path, windows: bool) {
    let key = EnvKey::from("PATH");
    let mut dirs: Vec<PathBuf> = vars
        .get(&key)
        .map(|path| std::env::split_paths(path).collect())
        .unwrap_or_default();
    let present = dirs.iter().any(|present| {
        if windows {
            present.as_os_str().eq_ignore_ascii_case(dir.as_os_str())
        } else {
            present == dir
        }
    });
    if !present {
        dirs.push(dir.to_owned());
        if let Ok(path) = std::env::join_paths(&dirs) {
            vars.insert(key, path);
        }
    }
}

/// Why Ghost's Node could not be put in place. Each is a sentence for the person.
#[derive(Debug, thiserror::Error)]
pub enum NodeError {
    #[error(
        "Ghost has no Node.js build for this computer. Install Node.js {floor} or newer with npm, then refresh agents.",
        floor = FLOOR_TEXT
    )]
    Unsupported,
    #[error("Ghost could not download Node.js {version}: {0}. Nothing was installed.", version = VERSION)]
    Download(#[from] DownloadError),
    #[error("Ghost could not unpack Node.js {version}: {0} Nothing was installed.", version = VERSION)]
    Unpack(String),
    #[error("Ghost could not save Node.js {version}: {0}", version = VERSION)]
    Io(#[from] std::io::Error),
}

/// One fetch at a time in this process; a second caller then finds the first one's result.
static FETCH: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Ghost's Node folder, downloading and unpacking the pinned build first when it is not there.
/// `report` hears the download's progress; `cancel` stops it at the next chunk. On any failure
/// nothing is left behind but the empty `<runtime>/node`.
pub async fn ensure(
    runtime: &Path,
    report: &(dyn Fn(Progress) + Send + Sync),
    cancel: &AtomicBool,
) -> Result<PathBuf, NodeError> {
    let release = release().ok_or(NodeError::Unsupported)?;
    let _one = FETCH.lock().await;
    if let Some(folder) = installed(runtime) {
        return Ok(folder);
    }
    let nodes = runtime.join("node");
    tokio::fs::create_dir_all(&nodes).await?;
    // Everything is fetched and unpacked in a folder of its own beside the result, and only a
    // checked, complete Node is renamed into place. The folder goes when this returns.
    let work = tempfile::Builder::new()
        .prefix(".fetch-")
        .tempdir_in(&nodes)?;
    let archive = work.path().join(release.file);
    let client = ghost_fetch::client(&HOSTS)?;
    let url = release.url();
    ghost_fetch::download(
        &client,
        &HOSTS,
        Pin {
            url: &url,
            size: release.size,
            digest: Digest::Sha256(release.sha256),
        },
        &archive,
        report,
        cancel,
    )
    .await?;
    let runtime = runtime.to_owned();
    let work_path = work.path().to_owned();
    let installed = tokio::task::spawn_blocking(move || {
        install_archive(&runtime, release, &archive, &work_path)
    })
    .await
    .map_err(|_| NodeError::Unpack("the unpacking stopped.".into()))??;
    drop(work);
    Ok(installed)
}

/// Checks a downloaded archive against the pin once more, unpacks it into `work`, and renames
/// its Node folder into place. Nothing in the archive runs. It blocks.
fn install_archive(
    runtime: &Path,
    release: &Release,
    archive: &Path,
    work: &Path,
) -> Result<PathBuf, NodeError> {
    verify(archive, release)?;
    let unpacked = work.join("unpacked");
    let unpacking = match release.format {
        Format::Zip => ghost_fetch::unzip(archive, &unpacked, UNPACK_LIMIT),
        Format::TarGz => ghost_fetch::untar_gz(archive, &unpacked, UNPACK_LIMIT),
    };
    unpacking.map_err(|error| NodeError::Unpack(error.to_string()))?;
    let top = unpacked.join(release.top());
    if !program_in(&top, release.windows()).is_file() {
        return Err(NodeError::Unpack(
            "the archive does not hold Node where a Node.js build keeps it.".into(),
        ));
    }
    let target = folder(runtime);
    // Only reached when `installed` found no Node there: what is left is Ghost's own unfinished
    // or damaged copy.
    if std::fs::symlink_metadata(&target).is_ok() {
        std::fs::remove_dir_all(&target)?;
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(&top, &target)?;
    std::fs::create_dir_all(bin_dir(&npm_prefix(runtime), release.windows()))?;
    Ok(target)
}

/// The archive on disk is the pinned one: its size, then its SHA-256.
fn verify(archive: &Path, release: &Release) -> Result<(), NodeError> {
    use std::io::Read;
    let mut checked = ghost_fetch::Checked::new(Pin {
        url: "",
        size: release.size,
        digest: Digest::Sha256(release.sha256),
    });
    let mut file = std::fs::File::open(archive)?;
    let mut buffer = vec![0; 256 * 1024];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        checked.take(&buffer[..read])?;
    }
    checked.finish()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::Digest as _;
    use std::io::Write;

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    /// A pin for bytes made in the test. Leaked: a `Release` holds `'static` text, as the real
    /// pins do.
    fn pin_for(bytes: &[u8], file: &'static str, format: Format, os: &'static str) -> Release {
        Release {
            os,
            arch: "x86_64",
            file,
            size: bytes.len() as u64,
            sha256: Box::leak(hex(&sha2::Sha256::digest(bytes)).into_boxed_str()),
            format,
        }
    }

    /// A zip shaped like Node's Windows build.
    fn windows_zip() -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer
            .start_file("node-fake-win-x64/node.exe", options)
            .unwrap();
        writer.write_all(b"not really node").unwrap();
        writer
            .start_file("node-fake-win-x64/node_modules/npm/bin/npm-cli.js", options)
            .unwrap();
        writer.write_all(b"// npm").unwrap();
        writer.finish().unwrap().into_inner()
    }

    /// A .tar.gz shaped like Node's macOS and Linux builds.
    fn unix_tgz() -> Vec<u8> {
        let mut builder = tar::Builder::new(Vec::new());
        let mut add = |path: &str, mode: u32, content: &[u8]| {
            let mut header = tar::Header::new_gnu();
            header.set_size(content.len() as u64);
            header.set_mode(mode);
            header.set_entry_type(tar::EntryType::Regular);
            builder.append_data(&mut header, path, content).unwrap();
        };
        add("node-fake-linux-x64/bin/node", 0o755, b"not really node");
        add(
            "node-fake-linux-x64/lib/node_modules/npm/bin/npm-cli.js",
            0o644,
            b"// npm",
        );
        let tar = builder.into_inner().unwrap();
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all(&tar).unwrap();
        gz.finish().unwrap()
    }

    #[test]
    fn every_pin_names_its_own_platforms_archive_with_a_full_digest() {
        let mut seen = std::collections::HashSet::new();
        for release in RELEASES {
            assert!(seen.insert((release.os, release.arch)), "{release:?}");
            assert_eq!(release.sha256.len(), 64, "{}", release.file);
            assert!(release.sha256.bytes().all(|b| b.is_ascii_hexdigit()));
            assert!(release.size > 20_000_000, "{}", release.file);
            assert!(release.file.starts_with(&format!("node-v{VERSION}-")));
            let (platform, extension) = match (release.os, release.format) {
                ("windows", Format::Zip) => ("win", ".zip"),
                ("macos", Format::TarGz) => ("darwin", ".tar.gz"),
                ("linux", Format::TarGz) => ("linux", ".tar.gz"),
                other => panic!("unexpected {other:?}"),
            };
            let arch = match release.arch {
                "x86_64" => "x64",
                "aarch64" => "arm64",
                other => panic!("unexpected {other}"),
            };
            assert_eq!(
                release.file,
                format!("node-v{VERSION}-{platform}-{arch}{extension}")
            );
            assert_eq!(
                release.url(),
                format!("https://nodejs.org/dist/v{VERSION}/{}", release.file)
            );
            assert_eq!(release.top(), format!("node-v{VERSION}-{platform}-{arch}"));
        }
        assert_eq!(seen.len(), 6);
        assert!(release_for("freebsd", "x86_64").is_none());
        assert_eq!(
            release_for("windows", "aarch64").map(|release| release.file),
            Some("node-v24.23.0-win-arm64.zip")
        );
    }

    #[test]
    fn the_floor_reads_what_node_prints() {
        assert_eq!(parse_version("v22.19.0\n"), Some((22, 19, 0)));
        assert_eq!(parse_version("  v24.23.0  "), Some((24, 23, 0)));
        assert_eq!(parse_version("26.1.0"), Some((26, 1, 0)));
        assert_eq!(
            parse_version("v23.0.0-nightly20250101abc"),
            Some((23, 0, 0))
        );
        for unreadable in ["", "node", "v22", "v22.x.0", "vv22.1.0"] {
            assert_eq!(parse_version(unreadable), None, "{unreadable:?}");
        }
        assert!(meets_floor((22, 19, 0)));
        assert!(meets_floor((22, 20, 0)));
        assert!(meets_floor((23, 0, 0)));
        assert!(!meets_floor((22, 18, 9)));
        assert!(!meets_floor((20, 99, 99)));
        assert!(!meets_floor((18, 0, 0)));
        let pinned = parse_version(VERSION).unwrap();
        assert!(meets_floor(pinned), "the pinned build passes its own floor");
    }

    #[test]
    fn the_layout_follows_each_platforms_build() {
        let runtime = Path::new("/data/runtime");
        let folder = folder(runtime);
        assert_eq!(folder, Path::new("/data/runtime/node/v24.23.0"));
        assert_eq!(npm_prefix(runtime), Path::new("/data/runtime/npm"));
        assert_eq!(program_in(&folder, true), folder.join("node.exe"));
        assert_eq!(program_in(&folder, false), folder.join("bin").join("node"));
        assert_eq!(bin_dir(&folder, true), folder);
        assert_eq!(bin_dir(&folder, false), folder.join("bin"));
    }

    #[test]
    fn ghosts_node_goes_first_once_and_npm_installs_beside_it() {
        let runtime = tempfile::tempdir().unwrap();
        let folder = folder(runtime.path());
        let windows = cfg!(windows);
        let elsewhere = runtime.path().join("elsewhere");
        let mut vars = EnvMap::new();
        vars.insert(
            EnvKey::from("PATH"),
            std::env::join_paths([elsewhere.clone(), bin_dir(&folder, windows)]).unwrap(),
        );
        vars.insert(EnvKey::from("npm_config_prefix"), "/old".into());
        put_first(&mut vars, runtime.path(), &folder, windows);
        let path: Vec<PathBuf> =
            std::env::split_paths(vars.get(&EnvKey::from("PATH")).unwrap()).collect();
        assert_eq!(
            path,
            vec![
                bin_dir(&npm_prefix(runtime.path()), windows),
                bin_dir(&folder, windows),
                elsewhere
            ]
        );
        let prefixes: Vec<_> = vars
            .iter()
            .filter(|(key, _)| {
                key.as_os_str()
                    .to_str()
                    .is_some_and(|name| name.eq_ignore_ascii_case("npm_config_prefix"))
            })
            .collect();
        assert_eq!(prefixes.len(), 1);
        assert_eq!(prefixes[0].1, &npm_prefix(runtime.path()).into_os_string());
    }

    #[test]
    fn a_checked_archive_is_unpacked_and_renamed_into_place() {
        for (bytes, file, format, os) in [
            (
                windows_zip(),
                "node-fake-win-x64.zip",
                Format::Zip,
                "windows",
            ),
            (
                unix_tgz(),
                "node-fake-linux-x64.tar.gz",
                Format::TarGz,
                "linux",
            ),
        ] {
            let runtime = tempfile::tempdir().unwrap();
            let work = tempfile::tempdir().unwrap();
            let archive = work.path().join(file);
            std::fs::write(&archive, &bytes).unwrap();
            let release = pin_for(&bytes, file, format, os);
            let placed = install_archive(runtime.path(), &release, &archive, work.path()).unwrap();
            assert_eq!(placed, folder(runtime.path()));
            assert_eq!(
                std::fs::read(program_in(&placed, release.windows())).unwrap(),
                b"not really node"
            );
            assert!(bin_dir(&npm_prefix(runtime.path()), release.windows()).is_dir());
            assert!(
                !work.path().join("unpacked").join(release.top()).exists(),
                "moved, not copied"
            );
        }
    }

    #[test]
    fn an_archive_that_does_not_match_its_pin_is_refused_and_nothing_is_installed() {
        let bytes = unix_tgz();
        let mut pin = pin_for(&bytes, "node-fake-linux-x64.tar.gz", Format::TarGz, "linux");
        let runtime = tempfile::tempdir().unwrap();
        let work = tempfile::tempdir().unwrap();
        let archive = work.path().join(pin.file);
        // The right length with one byte changed.
        let mut changed = bytes.clone();
        let last = changed.len() - 1;
        changed[last] ^= 1;
        std::fs::write(&archive, &changed).unwrap();
        let refused = install_archive(runtime.path(), &pin, &archive, work.path()).unwrap_err();
        assert!(
            matches!(refused, NodeError::Download(DownloadError::Mismatch)),
            "{refused:?}"
        );
        assert_eq!(
            refused.to_string(),
            "Ghost could not download Node.js 24.23.0: the download did not match the pinned checksum. Nothing was installed."
        );
        // A different length is refused the same way, before any digest.
        std::fs::write(&archive, &bytes[..bytes.len() - 1]).unwrap();
        assert!(install_archive(runtime.path(), &pin, &archive, work.path()).is_err());
        pin.size += 1;
        std::fs::write(&archive, &bytes).unwrap();
        assert!(install_archive(runtime.path(), &pin, &archive, work.path()).is_err());
        assert!(!folder(runtime.path()).exists());
        assert!(
            !work.path().join("unpacked").exists(),
            "nothing was unpacked"
        );
    }

    #[test]
    fn an_archive_without_node_where_node_keeps_it_is_refused() {
        let mut builder = tar::Builder::new(Vec::new());
        let mut header = tar::Header::new_gnu();
        header.set_size(1);
        header.set_mode(0o644);
        header.set_entry_type(tar::EntryType::Regular);
        builder
            .append_data(&mut header, "node-fake-linux-x64/README.md", &b"x"[..])
            .unwrap();
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all(&builder.into_inner().unwrap()).unwrap();
        let bytes = gz.finish().unwrap();
        let release = pin_for(&bytes, "node-fake-linux-x64.tar.gz", Format::TarGz, "linux");
        let runtime = tempfile::tempdir().unwrap();
        let work = tempfile::tempdir().unwrap();
        let archive = work.path().join(release.file);
        std::fs::write(&archive, &bytes).unwrap();
        assert!(matches!(
            install_archive(runtime.path(), &release, &archive, work.path()),
            Err(NodeError::Unpack(_))
        ));
        assert!(!folder(runtime.path()).exists());
    }

    #[tokio::test]
    async fn without_ghosts_node_the_environment_is_left_alone() {
        let runtime = tempfile::tempdir().unwrap();
        let mut vars = EnvMap::new();
        vars.insert(EnvKey::from("PATH"), "/nowhere".into());
        let finished =
            env_finish(runtime.path().to_owned(), LeftoverRegistry::disabled())(vars.clone()).await;
        assert_eq!(finished.len(), vars.len());
        assert_eq!(
            finished.get(&EnvKey::from("PATH")),
            vars.get(&EnvKey::from("PATH"))
        );
    }

    /// Agents installed with Ghost's Node stay findable once Ghost's Node is not the one in use,
    /// after everything else on `PATH`, and npm's own prefix is left to npm.
    #[tokio::test]
    async fn agents_installed_with_ghosts_node_stay_on_path_after_the_rest() {
        let Some(release) = release() else {
            return;
        };
        let runtime = tempfile::tempdir().unwrap();
        let installed_agents = bin_dir(&npm_prefix(runtime.path()), release.windows());
        std::fs::create_dir_all(&installed_agents).unwrap();
        let mut vars = EnvMap::new();
        vars.insert(EnvKey::from("PATH"), "/nowhere".into());
        let finish = env_finish(runtime.path().to_owned(), LeftoverRegistry::disabled());
        let finished = finish(vars).await;
        let path: Vec<PathBuf> =
            std::env::split_paths(finished.get(&EnvKey::from("PATH")).unwrap()).collect();
        assert_eq!(
            path,
            vec![PathBuf::from("/nowhere"), installed_agents.clone()]
        );
        assert!(!finished.contains_key(&EnvKey::from("NPM_CONFIG_PREFIX")));
        let again = finish(finished.clone()).await;
        assert_eq!(
            again.get(&EnvKey::from("PATH")),
            finished.get(&EnvKey::from("PATH"))
        );
    }

    /// The real thing: the pinned archive for this computer from nodejs.org, checked, unpacked,
    /// run, and its npm found the way the installer finds it. Ignored by default: it downloads.
    /// `cargo test -p ghost-agents --lib real_node -- --ignored`.
    #[tokio::test]
    #[ignore = "downloads Node.js from nodejs.org"]
    async fn real_node_downloads_verifies_unpacks_and_runs() {
        let release = release().expect("a pinned build for this computer");
        let runtime = tempfile::tempdir().unwrap();
        let folder = ensure(runtime.path(), &|_| {}, &AtomicBool::new(false))
            .await
            .unwrap();
        assert_eq!(installed(runtime.path()), Some(folder.clone()));
        let program = program_in(&folder, release.windows());
        let output = std::process::Command::new(&program)
            .arg("--version")
            .output()
            .unwrap();
        let printed = String::from_utf8_lossy(&output.stdout);
        println!("{} --version: {printed}", program.display());
        assert_eq!(parse_version(&printed), parse_version(VERSION));
        let mut vars = EnvMap::new();
        vars.insert(EnvKey::from("PATH"), "".into());
        put_first(&mut vars, runtime.path(), &folder, release.windows());
        let npm = find_program("npm", &vars).expect("npm beside Node");
        assert!(
            crate::installer::npm_entry(&npm).is_some(),
            "{}",
            npm.display()
        );
        assert!(usable(&vars, &LeftoverRegistry::disabled()).await);
        // A second call finds it in place and fetches nothing.
        let again = ensure(
            runtime.path(),
            &|_| panic!("no second download"),
            &AtomicBool::new(false),
        )
        .await
        .unwrap();
        assert_eq!(again, folder);
    }

    /// With Ghost's Node unpacked and no Node on `PATH` at all, Ghost's goes first. The fake
    /// `node` is never run: there is none on `PATH` to ask.
    #[tokio::test]
    async fn with_ghosts_node_and_none_of_the_computers_own_ghosts_goes_first() {
        let Some(release) = release() else {
            return;
        };
        let runtime = tempfile::tempdir().unwrap();
        let program = program_in(&folder(runtime.path()), release.windows());
        std::fs::create_dir_all(program.parent().unwrap()).unwrap();
        std::fs::write(&program, b"not really node").unwrap();
        let empty = runtime.path().join("empty");
        std::fs::create_dir_all(&empty).unwrap();
        let mut vars = EnvMap::new();
        vars.insert(EnvKey::from("PATH"), empty.clone().into_os_string());
        let finished =
            env_finish(runtime.path().to_owned(), LeftoverRegistry::disabled())(vars).await;
        let path: Vec<PathBuf> =
            std::env::split_paths(finished.get(&EnvKey::from("PATH")).unwrap()).collect();
        assert_eq!(path[1], bin_dir(&folder(runtime.path()), release.windows()));
        assert_eq!(path.last(), Some(&empty));
        assert!(finished.contains_key(&EnvKey::from("NPM_CONFIG_PREFIX")));
    }
}
