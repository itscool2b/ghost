// Makes the two secrets accounts need that nobody else gives us (docs/accounts.md, "Setting it
// up"): the pepper sign-in codes are kept under, and the Ed25519 key entitlements are signed
// with. Both go only to the file named, which must not exist yet, one `NAME=value` a line, to be
// put on the site's Worker as secrets and then deleted. What is printed is the public half, for
// the relay's PLAN_KEYS variable: it can check an entitlement and can never make one.
//
//   node apps/web-worker/scripts/account-keys.mjs <file> [key id]
//
// A new key id (k2, k3, ...) is how a signing key is replaced: the relay lists both public keys
// until every entitlement signed with the old one has run out (an hour, and three days' grace).
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The secrets and the public key for a key id. */
export function makeKeys(id = "k1") {
  if (!/^[A-Za-z0-9]{1,16}$/.test(id)) throw new Error("A key id is 1 to 16 letters and digits.");
  const pair = generateKeyPairSync("ed25519");
  const secret = pair.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url");
  return {
    pepper: randomBytes(32).toString("base64url"),
    signingKey: `${id}:${secret}`,
    // The 32 raw bytes of the public key, as the relay reads them.
    planKey: `${id}:${pair.publicKey.export({ format: "jwk" }).x}`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [file, id] = process.argv.slice(2);
  if (!file) {
    console.error("usage: account-keys.mjs <file that does not exist yet> [key id]");
    process.exit(2);
  }
  const keys = makeKeys(id);
  // `wx`: never over a file that is there, and readable by this user only.
  writeFileSync(file, `ACCOUNT_PEPPER=${keys.pepper}\nPLAN_SIGNING_KEY=${keys.signingKey}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  console.log(`Wrote ACCOUNT_PEPPER and PLAN_SIGNING_KEY to ${file}.`);
  console.log("Put each on the site's Worker as a secret, then delete the file.");
  console.log(`For the relay's PLAN_KEYS variable (public): ${keys.planKey}`);
}
