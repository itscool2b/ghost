//! The Android emulator's life: started with no window of its own, watched until it has booted,
//! and stopped so that it saves its state for a quick start next time.

use std::ffi::OsString;
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use process_wrap::tokio::{ChildWrapper, CommandWrap, KillOnDrop};

use crate::Error;
use crate::adb::Adb;

/// The console ports Ghost's emulators take: even numbers, each with the odd one after it for adb.
/// Android Studio counts up from 5554; starting here keeps the two apart.
const FIRST_PORT: u16 = 5580;
const LAST_PORT: u16 = 5598;

/// What draws the emulator's screen.
///
/// An emulator with no window of its own picks its software renderer (SwiftShader) when it is
/// left to choose, whatever graphics card the computer has: the phone's whole screen, and every
/// app's drawing on it, is then worked out on the processor, beside the emulator's own cores and
/// the video's encoder. That was most of "the simulators are super laggy" (owner, 1 December
/// 2026; on their computer the log named SwiftShader with a GeForce RTX in the machine). So Ghost
/// asks for the computer's graphics card, and falls back when that does not start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Graphics {
    /// The computer's graphics card (`-gpu host`).
    Card,
    /// The emulator's own choice, which with no window is its software renderer. This is what
    /// every start was until December 2026, and it runs anywhere.
    Software,
}

/// The file in the emulator's home that says the graphics card did not start an emulator here,
/// holding when (seconds since 1970).
const SOFTWARE_NOTE: &str = "graphics-software";
/// How long that note is believed. After it, the card is tried again: a new driver or a new
/// emulator may have fixed what failed.
const SOFTWARE_NOTE_LASTS: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// What should draw an emulator started now.
///
/// - `GHOST_EMULATOR_GPU` set to `software` or `host` decides, for a computer where the choice
///   below is wrong.
/// - The card did not start an emulator here in the last 30 days: software.
/// - Linux with no display (a server, a container): software, since there is no card to ask.
/// - Otherwise the card.
pub fn graphics(emulator_home: &Path, variable: impl Fn(&str) -> Option<OsString>) -> Graphics {
    match variable("GHOST_EMULATOR_GPU")
        .and_then(|value| value.into_string().ok())
        .as_deref()
    {
        Some("software") => return Graphics::Software,
        Some("host") => return Graphics::Card,
        _ => {}
    }
    let noted = std::fs::read_to_string(emulator_home.join(SOFTWARE_NOTE))
        .ok()
        .and_then(|text| text.trim().parse::<u64>().ok());
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since| since.as_secs())
        .unwrap_or(0);
    if noted.is_some_and(|at| now.saturating_sub(at) < SOFTWARE_NOTE_LASTS.as_secs()) {
        return Graphics::Software;
    }
    let display = |name: &str| variable(name).is_some_and(|value| !value.is_empty());
    if cfg!(target_os = "linux") && !display("DISPLAY") && !display("WAYLAND_DISPLAY") {
        return Graphics::Software;
    }
    Graphics::Card
}

/// Notes that the graphics card did not start an emulator here, so the next starts do not try it.
pub fn note_software(emulator_home: &Path) {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since| since.as_secs())
        .unwrap_or(0);
    let _ = std::fs::create_dir_all(emulator_home);
    let _ = std::fs::write(emulator_home.join(SOFTWARE_NOTE), now.to_string());
}

/// How to start one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    /// The SDK that holds the emulator and the AVD's image.
    pub sdk_root: PathBuf,
    /// Ghost's folder of AVDs.
    pub avd_home: PathBuf,
    /// Where the emulator keeps its own settings, apart from the person's `~/.android`.
    pub emulator_home: PathBuf,
    pub name: String,
    pub port: u16,
    /// A file for what the emulator prints.
    pub log: PathBuf,
    pub graphics: Graphics,
}

/// The emulator's arguments for `launch`, whose name was checked.
fn arguments(name: &str, launch: &Launch) -> Vec<OsString> {
    let mut arguments: Vec<OsString> = [
        "-avd",
        name,
        "-no-window",
        "-no-audio",
        "-no-boot-anim",
        "-no-metrics",
        "-port",
    ]
    .into_iter()
    .map(OsString::from)
    .collect();
    arguments.push(launch.port.to_string().into());
    if launch.graphics == Graphics::Card {
        arguments.extend(["-gpu", "host"].map(OsString::from));
    }
    arguments
}

/// A running emulator. Dropping it ends the process and everything it started (the virtual
/// machine is a child of the emulator's own launcher on Windows).
#[derive(Debug)]
pub struct Emulator {
    child: Box<dyn ChildWrapper>,
    pub port: u16,
    pub serial: String,
    /// What this one was started to draw with.
    pub graphics: Graphics,
    log: PathBuf,
}

/// The serial adb gives the emulator on console port `port`.
pub fn serial(port: u16) -> String {
    format!("emulator-{port}")
}

/// A console port nobody is using, not among `taken`.
pub fn free_port(taken: &[u16]) -> Option<u16> {
    (FIRST_PORT..=LAST_PORT).step_by(2).find(|port| {
        !taken.contains(port)
            && [*port, *port + 1]
                .iter()
                .all(|port| TcpListener::bind((Ipv4Addr::LOCALHOST, *port)).is_ok())
    })
}

/// Starts the emulator. It has booted once [`Emulator::wait_booted`] returns.
pub fn start(launch: &Launch) -> Result<Emulator, Error> {
    let name = crate::avd::checked_name(&launch.name)?;
    if let Some(parent) = launch.log.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::create_dir_all(&launch.emulator_home)?;
    let log = std::fs::File::create(&launch.log)?;
    let mut command = crate::command(&crate::sdk::emulator_in(&launch.sdk_root));
    command
        .args(arguments(name, launch))
        .env("ANDROID_SDK_ROOT", &launch.sdk_root)
        .env("ANDROID_HOME", &launch.sdk_root)
        .env("ANDROID_AVD_HOME", &launch.avd_home)
        .env("ANDROID_EMULATOR_HOME", &launch.emulator_home)
        .stdout(Stdio::from(log.try_clone()?))
        .stderr(Stdio::from(log));
    let mut wrapped = CommandWrap::from(command);
    wrapped.wrap(KillOnDrop);
    #[cfg(unix)]
    wrapped.wrap(process_wrap::tokio::ProcessGroup::leader());
    #[cfg(windows)]
    {
        use process_wrap::tokio::{CreationFlags, JobObject};
        wrapped.wrap(CreationFlags(
            windows::Win32::System::Threading::CREATE_NO_WINDOW,
        ));
        wrapped.wrap(JobObject);
    }
    let child = wrapped
        .spawn()
        .map_err(|error| Error::Device(format!("The emulator could not be started: {error}")))?;
    Ok(Emulator {
        child,
        port: launch.port,
        serial: serial(launch.port),
        graphics: launch.graphics,
        log: launch.log.clone(),
    })
}

impl Emulator {
    /// The process id, for the Processes page.
    pub fn pid(&self) -> Option<u32> {
        self.child.id()
    }

    /// Whether the process has ended.
    pub fn ended(&mut self) -> bool {
        !matches!(self.child.try_wait(), Ok(None))
    }

    /// Why the emulator ended, from what it printed.
    pub fn failure(&self) -> String {
        let log = std::fs::read(&self.log).unwrap_or_default();
        explain(&String::from_utf8_lossy(&log))
    }

    /// Whether what it printed names a cause Ghost knows, which the graphics card is never one
    /// of: a full disk, no hypervisor, the same device running twice.
    pub fn failure_is_known(&self) -> bool {
        let log = std::fs::read(&self.log).unwrap_or_default();
        known(&String::from_utf8_lossy(&log).to_ascii_lowercase()).is_some()
    }

    /// What the emulator says draws its screen ("NVIDIA GeForce ...", "Google SwiftShader"), once
    /// it has said so.
    pub fn drawn_by(&self) -> Option<String> {
        let log = std::fs::read(&self.log).unwrap_or_default();
        drawn_by(&String::from_utf8_lossy(&log))
    }

    /// Stops the emulator: asked first, so it saves its state, then killed if it does not go.
    pub async fn stop(mut self, adb_program: &Path, adb: &Adb, patience: Duration) {
        let mut ask = crate::command(adb_program);
        ask.arg("-P")
            .arg(adb.port().to_string())
            .arg("-s")
            .arg(&self.serial)
            .arg("emu")
            .arg("kill");
        ask.stdout(Stdio::null()).stderr(Stdio::null());
        let _ = tokio::time::timeout(Duration::from_secs(10), ask.status()).await;
        if tokio::time::timeout(patience, self.child.wait())
            .await
            .is_ok()
        {
            return;
        }
        self.kill().await;
    }

    /// Ends the process and what it started, at once.
    pub async fn kill(mut self) {
        let _ = Box::into_pin(self.child.kill()).await;
    }
}

/// Whether Android on `serial` has finished starting.
pub async fn booted(adb: &Adb, serial: &str) -> bool {
    let asked = adb
        .shell(
            serial,
            "getprop sys.boot_completed",
            64,
            Duration::from_secs(5),
        )
        .await;
    matches!(&asked, Ok(output) if output.text() == "1")
}

/// What the emulator's log says draws its screen: the text in brackets after the translator's
/// name, as in `Graphics Adapter Android Emulator OpenGL ES Translator (Google SwiftShader)`.
fn drawn_by(log: &str) -> Option<String> {
    let line = log
        .lines()
        .find(|line| line.contains("Graphics Adapter") && line.contains("Translator ("))?;
    let inside = line.split_once("Translator (")?.1.trim_end();
    let inside = inside.strip_suffix(')').unwrap_or(inside);
    Some(inside.chars().take(120).collect())
}

/// A cause Ghost knows in the emulator's log (given in lower case), as what to do about it.
fn known(lower: &str) -> Option<&'static str> {
    if lower.contains("not enough disk space") || lower.contains("not enough space") {
        Some("The disk is too full for the emulator.")
    } else if lower
        .lines()
        .any(|line| line.contains("whpx") && (line.contains(" not ") || line.contains("fail")))
    {
        Some(
            "Windows Hypervisor Platform is not turned on. Turn it on in \"Turn Windows features on or off\", then restart the computer.",
        )
    } else if lower.contains("/dev/kvm") {
        Some("This user cannot use KVM. Add the user to the kvm group, then sign in again.")
    } else if lower.contains("running multiple emulators with the same avd") {
        Some("That device is already running.")
    } else if lower.contains("cannot find avd system path")
        || lower.contains("broken avd system path")
    {
        Some("The device's Android image is missing. Set the device up again.")
    } else {
        None
    }
}

/// The emulator's last words, turned into what the person can do about it.
fn explain(log: &str) -> String {
    if let Some(known) = known(&log.to_ascii_lowercase()) {
        return known.to_owned();
    }
    let last = log
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| {
            let line = line.to_ascii_lowercase();
            line.contains("error") || line.contains("fatal") || line.contains("panic")
        })
        .or_else(|| {
            log.lines()
                .rev()
                .map(str::trim)
                .find(|line| !line.is_empty())
        });
    match last {
        Some(line) => {
            let line: String = line.chars().take(300).collect();
            format!("The emulator stopped while starting: {line}")
        }
        None => "The emulator stopped while starting and gave no reason.".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ports_are_even_free_and_not_taken() {
        let first = free_port(&[]).unwrap();
        assert!((FIRST_PORT..=LAST_PORT).contains(&first) && first.is_multiple_of(2));
        let held = TcpListener::bind((Ipv4Addr::LOCALHOST, first));
        let second = free_port(&[]).unwrap();
        assert_ne!(first, second, "a port in use is skipped");
        drop(held);
        let third = free_port(&[first]).unwrap();
        assert_ne!(third, first, "a port that is taken is skipped");
        let all: Vec<u16> = (FIRST_PORT..=LAST_PORT).step_by(2).collect();
        assert_eq!(free_port(&all), None);
        assert_eq!(serial(5580), "emulator-5580");
    }

    #[test]
    fn known_failures_say_what_to_do() {
        assert!(
            explain("ERROR | Not enough disk space to run AVD 'x'. Exiting...")
                .contains("disk is too full")
        );
        assert!(
            explain("WHPX is not installed or not usable").contains("Windows Hypervisor Platform")
        );
        assert!(explain("ERROR | /dev/kvm device: permission denied").contains("kvm group"));
        assert!(
            explain(
                "ERROR | Running multiple emulators with the same AVD is an experimental feature."
            )
            .contains("already running")
        );
        assert!(
            explain("PANIC: Cannot find AVD system path. Please define ANDROID_SDK_ROOT")
                .contains("image is missing")
        );
        assert_eq!(
            explain("INFO | boot\nFATAL | something odd happened\nINFO | bye\n"),
            "The emulator stopped while starting: FATAL | something odd happened"
        );
        assert_eq!(
            explain("\n\n"),
            "The emulator stopped while starting and gave no reason."
        );
        assert_eq!(
            explain("just a line\n"),
            "The emulator stopped while starting: just a line"
        );
    }

    #[test]
    fn a_bad_name_never_reaches_the_command_line() {
        let folder = tempfile::tempdir().unwrap();
        let launch = Launch {
            sdk_root: folder.path().to_owned(),
            avd_home: folder.path().to_owned(),
            emulator_home: folder.path().join("home"),
            name: "-wipe-data".into(),
            port: 5580,
            log: folder.path().join("log.txt"),
            graphics: Graphics::Card,
        };
        assert!(matches!(start(&launch), Err(Error::Refused(_))));
        assert!(!folder.path().join("log.txt").exists());
    }

    #[test]
    fn the_graphics_card_is_asked_for_and_software_is_the_emulators_own_choice() {
        let folder = tempfile::tempdir().unwrap();
        let mut launch = Launch {
            sdk_root: folder.path().to_owned(),
            avd_home: folder.path().to_owned(),
            emulator_home: folder.path().join("home"),
            name: "ghost_phone_1".into(),
            port: 5582,
            log: folder.path().join("log.txt"),
            graphics: Graphics::Card,
        };
        let line = |launch: &Launch| {
            arguments("ghost_phone_1", launch)
                .iter()
                .map(|argument| argument.to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join(" ")
        };
        assert_eq!(
            line(&launch),
            "-avd ghost_phone_1 -no-window -no-audio -no-boot-anim -no-metrics -port 5582 -gpu host"
        );
        // Software passes no mode at all: exactly the command every start was before.
        launch.graphics = Graphics::Software;
        assert_eq!(
            line(&launch),
            "-avd ghost_phone_1 -no-window -no-audio -no-boot-anim -no-metrics -port 5582"
        );
    }

    #[test]
    fn the_card_is_the_choice_unless_it_failed_here_or_there_is_none() {
        let folder = tempfile::tempdir().unwrap();
        let home = folder.path().join("home");
        let with = |pairs: &'static [(&'static str, &'static str)]| {
            move |name: &str| {
                pairs
                    .iter()
                    .find(|(key, _)| *key == name)
                    .map(|(_, value)| OsString::from(value))
            }
        };
        let shown = with(&[("DISPLAY", ":0")]);
        assert_eq!(graphics(&home, shown), Graphics::Card);
        // A Linux computer with no display has no card to ask; elsewhere there always is one.
        let expected = if cfg!(target_os = "linux") {
            Graphics::Software
        } else {
            Graphics::Card
        };
        assert_eq!(graphics(&home, with(&[])), expected);
        assert_eq!(graphics(&home, with(&[("DISPLAY", "")])), expected);
        assert_eq!(
            graphics(&home, with(&[("WAYLAND_DISPLAY", "wayland-0")])),
            Graphics::Card
        );

        // The card failed here: software from then on, and the variable still decides.
        note_software(&home);
        assert_eq!(graphics(&home, shown), Graphics::Software);
        assert_eq!(
            graphics(
                &home,
                with(&[("DISPLAY", ":0"), ("GHOST_EMULATOR_GPU", "host")])
            ),
            Graphics::Card
        );
        // A note older than thirty days is not believed: the card gets another go.
        std::fs::write(home.join(SOFTWARE_NOTE), "1000").unwrap();
        assert_eq!(graphics(&home, shown), Graphics::Card);
        // Nor one that is not a time.
        std::fs::write(home.join(SOFTWARE_NOTE), "yes").unwrap();
        assert_eq!(graphics(&home, shown), Graphics::Card);
        std::fs::remove_file(home.join(SOFTWARE_NOTE)).unwrap();
        assert_eq!(
            graphics(
                &home,
                with(&[("DISPLAY", ":0"), ("GHOST_EMULATOR_GPU", "software")])
            ),
            Graphics::Software
        );
        // Any other value is ignored.
        assert_eq!(
            graphics(
                &home,
                with(&[("DISPLAY", ":0"), ("GHOST_EMULATOR_GPU", "fast")])
            ),
            Graphics::Card
        );
    }

    #[test]
    fn the_log_says_what_draws_and_which_failures_are_known() {
        // The two lines the emulator printed on one computer, without and with the card.
        assert_eq!(
            drawn_by(
                "INFO         | Graphics Adapter Vendor Google (Google Inc.)\nINFO         | Graphics Adapter Android Emulator OpenGL ES Translator (Google SwiftShader)\n"
            )
            .as_deref(),
            Some("Google SwiftShader")
        );
        assert_eq!(
            drawn_by(
                "INFO         | Graphics Adapter Android Emulator OpenGL ES Translator (NVIDIA GeForce RTX 5080/PCIe/SSE2)"
            )
            .as_deref(),
            Some("NVIDIA GeForce RTX 5080/PCIe/SSE2")
        );
        assert_eq!(drawn_by("INFO | boot"), None);
        // A known cause is not the card's doing, so it is not tried again without it.
        assert!(known("error | not enough disk space to run avd").is_some());
        assert!(known("fatal | could not initialize emulated framebuffer").is_none());
        assert!(known("").is_none());
    }
}
