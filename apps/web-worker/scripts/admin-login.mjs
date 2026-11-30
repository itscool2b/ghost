// Makes the admin page's username and password (docs/admin.md, "Signing in"). The two go only to
// the file named, which must not exist yet, for the owner to keep in a password manager. What is
// printed is the Worker's ADMIN_LOGIN secret: the username, a random salt and the SHA-256 of the
// salt then the password, which is all the site keeps (src/admin.rs).
//
//   node apps/web-worker/scripts/admin-login.mjs <file>
//   ... then put the printed line on the Worker as its ADMIN_LOGIN secret.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";
/** Symbols a form, a shell and a password manager all take as they are: no quotes, no spaces. */
const SYMBOLS = "!#$%&*+-=?@^_~";
/** 76 characters: 32 of them are about 200 bits. */
export const ALPHABET = UPPER + LOWER + DIGITS + SYMBOLS;
export const LENGTH = 32;

/** A password of `length` characters drawn evenly from ALPHABET, with at least one of each kind. */
export function makePassword(length = LENGTH) {
  for (;;) {
    let password = "";
    for (let index = 0; index < length; index += 1)
      password += ALPHABET[randomInt(ALPHABET.length)];
    const kinds = [UPPER, LOWER, DIGITS, SYMBOLS];
    if (kinds.every((kind) => [...password].some((character) => kind.includes(character))))
      return password;
  }
}

/** "owner-" and ten letters and digits that cannot be misread (no 0, o, 1, l). */
export function makeUsername() {
  const characters = "abcdefghijkmnpqrstuvwxyz23456789";
  let name = "owner-";
  for (let index = 0; index < 10; index += 1) name += characters[randomInt(characters.length)];
  return name;
}

/** The ADMIN_LOGIN secret for `username` and `password`: `<username> <salt> <hash>`, hex. */
export function loginSecret(username, password, salt = randomBytes(16)) {
  const hash = createHash("sha256").update(salt).update(password, "utf8").digest("hex");
  return [username, salt.toString("hex"), hash].join(" ");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file] = process.argv.slice(2);
  if (!file) {
    console.error("Name the file the username and password go to: admin-login.mjs <file>");
    process.exit(2);
  }
  const username = makeUsername();
  const password = makePassword();
  const day = new Date().toISOString().slice(0, 10);
  // "wx": an existing file is never overwritten, so a kept password is never lost.
  writeFileSync(
    file,
    [
      "Ghost admin sign-in (onghost.dev/admin)",
      `Username: ${username}`,
      `Password: ${password}`,
      `Made ${day}. Keep both in your password manager; the site keeps only a hash of the password.`,
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
  console.log(loginSecret(username, password));
}
