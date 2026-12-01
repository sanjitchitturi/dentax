import { inventoryConnection } from "../server/connection.js";
import { invite, claim } from "../server/invitations.js";
import { readRecords, project, mark } from "../server/records.js";
import { billing } from "../server/billing.js";
import { emailCode, verifyEmail } from "../server/verify-email.js";
import pg from "pg";
import {
  publicUser,
  practiceView,
  assertMovementLocations,
} from "../server/access.js";
import { sealSecret, openSecret } from "../server/identity.js";
import { alertKinds } from "../src/alerts.js";
import { newSecret, verifyOtp } from "../src/otp.js";
import {
  randomBytes,
  randomUUID,
  scrypt as hash,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { apply, empty, operational, roles } from "../src/model.js";
const scrypt = promisify(hash),
  digest = (v) => createHash("sha256").update(v).digest("hex");
let pool;
async function database() {
  const url = inventoryConnection();
  pool ??= new pg.Pool({
    connectionString: url,
    max: 3,
    connectionTimeoutMillis: 5000,
  });
  return pool.connect();
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}
export function createPracticeHandler(connect = database, deliver = fetch) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    let db, recovery, sessionCookie, deviceCookie;
    try {
      if (
        req.method !== "POST" ||
        req.headers["content-type"]?.split(";")[0] !== "application/json"
      )
        return res.status(405).end();
      if (
        req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host
      )
        return res.status(403).end();
      const a = req.body,
        op = a.op;
      const operations = [
        "send-code",
        "register",
        "login",
        "recover",
        "state",
        "logout",
        "move",
        "document",
        "download",
        "offline-device",
        "staff",
        "delegation",
        "locations",
        "preferences",
        "suspend",
        "unsuspend",
        "invite",
        "checkout",
        "portal",
      ];
      if (!operations.includes(op))
        return res.status(400).json({ error: "Unknown practice operation." });
      db = await connect();
      await db.query("BEGIN");
      const token =
        (req.headers.cookie || "").match(/(?:^|; )dentax2=([a-f0-9]+)/)?.[1] ||
        "";
      let u = (
        await db.query(
          "SELECT u.* FROM dentax_v2_sessions t JOIN dentax_v2_staff u ON u.id=t.staff WHERE t.token=$1 AND expires>now() AND NOT u.suspended",
          [digest(token)],
        )
      ).rows[0];
      if (op === "send-code") {
        const email = String(a.email || "")
          .trim()
          .toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
          throw Error("Enter your email address.");
        await emailCode(db, email, deliver);
        await db.query("COMMIT");
        return res.json({ sent: true });
      }
      if (["register", "login", "staff"].includes(op)) {
        if (op === "staff" && u?.role !== "Owner")
          throw Error("Owner access required.");
        const email = String(a.email || "")
            .trim()
            .toLowerCase(),
          pass = String(a.password || "");
        if (
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          email.length > 200 ||
          pass.length > 256
        )
          throw Error("Enter a valid email and password.");
        if (op === "login") {
          const limit = await db.query(
            "INSERT INTO dentax_v2_attempts VALUES ($1,1,now()) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN dentax_v2_attempts.started<now()-interval '15 minutes' THEN 1 ELSE dentax_v2_attempts.n+1 END,started=CASE WHEN dentax_v2_attempts.started<now()-interval '15 minutes' THEN now() ELSE dentax_v2_attempts.started END RETURNING n",
            [digest(email)],
          );
          if (limit.rows[0].n > 12) {
            await db.query("COMMIT");
            return res.status(429).json({ error: "Try again in 15 minutes." });
          }
          u = (
            await db.query("SELECT * FROM dentax_v2_staff WHERE email=$1", [
              email,
            ])
          ).rows[0];
          const candidate = await scrypt(pass, u?.salt || "dentax-login", 64);
          if (
            !u ||
            u.suspended ||
            !timingSafeEqual(candidate, Buffer.from(u.password, "hex"))
          ) {
            await db.query("COMMIT");
            return res
              .status(401)
              .json({ error: "Email or password was incorrect." });
          }
          if (operational.includes(u.role)) {
            if (!u.otp) {
              const pending = u.otp_pending
                ? openSecret(u.otp_pending)
                : newSecret();
              if (!u.otp_pending || !verifyOtp(pending, a.code)) {
                if (!u.otp_pending)
                  await db.query(
                    "UPDATE dentax_v2_staff SET otp_pending=$1 WHERE id=$2 AND otp IS NULL",
                    [sealSecret(pending), u.id],
                  );
                await db.query("COMMIT");
                return res.json({ enrol: pending });
              }
              u.otp = sealSecret(pending);
              await db.query(
                "UPDATE dentax_v2_staff SET otp=$1,otp_pending=NULL WHERE id=$2",
                [u.otp, u.id],
              );
            }
            if (!verifyOtp(openSecret(u.otp), a.code)) {
              await db.query("COMMIT");
              return res
                .status(401)
                .json({ error: "Enter the current authenticator code." });
            }
          }
        } else {
          if (pass.length < 12 || !a.name?.trim() || a.name.length > 120)
            throw Error(
              "Enter a name and a password of at least 12 characters.",
            );
          const invited =
            op === "register" && a.invitation
              ? await claim(db, a.invitation, email)
              : null;
          const practice =
              invited?.practice ||
              (op === "register" ? randomUUID() : u.practice),
            role = invited?.role || (op === "register" ? "Owner" : a.role);
          if (!roles.includes(role)) throw Error("Choose a valid role.");
          if (op === "register") {
            if (!invited && !(await verifyEmail(db, email, a.verification))) {
              await db.query("COMMIT");
              return res
                .status(400)
                .json({ error: "Verify your email using a current code." });
            }
            if (!invited && (!a.practice?.trim() || a.practice.length > 120))
              throw Error("Enter the practice name.");
            if (!invited)
              await db.query("INSERT INTO dentax_v2_practices VALUES($1,$2)", [
                practice,
                empty(a.practice.trim()),
              ]);
          }
          const salt = randomBytes(16).toString("hex"),
            password = (await scrypt(pass, salt, 64)).toString("hex");
          const added = (
            await db.query(
              "INSERT INTO dentax_v2_staff(id,email,name,role,practice,salt,password) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
              [
                randomUUID(),
                email,
                a.name.trim(),
                role,
                practice,
                salt,
                password,
              ],
            )
          ).rows[0];
          recovery = randomBytes(24).toString("hex");
          await db.query("UPDATE dentax_v2_staff SET recovery=$1 WHERE id=$2", [
            digest(recovery),
            added.id,
          ]);
          if (op === "register") {
            if (
              !/^[A-Z2-7]{32}$/.test(a.secret || "") ||
              !verifyOtp(a.secret, a.code)
            )
              throw Error("Verify the code from your authenticator.");
            await db.query("UPDATE dentax_v2_staff SET otp=$1 WHERE id=$2", [
              sealSecret(a.secret),
              added.id,
            ]);
            u = added;
          }
        }
        if (op !== "staff") {
          const sid = randomBytes(32).toString("hex");
          await db.query(
            "INSERT INTO dentax_v2_sessions VALUES($1,$2,now()+interval '8 hours')",
            [digest(sid), u.id],
          );
          sessionCookie =
            "dentax2=" +
            sid +
            "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800";
        }
      }
      if (op === "recover") {
        const attempts = await db.query(
          "INSERT INTO dentax_v2_attempts VALUES($1,1,now()) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN dentax_v2_attempts.started<now()-interval '15 minutes' THEN 1 ELSE dentax_v2_attempts.n+1 END,started=CASE WHEN dentax_v2_attempts.started<now()-interval '15 minutes' THEN now() ELSE dentax_v2_attempts.started END RETURNING n",
          [
            "recover-" +
              digest(
                String(a.email || "")
                  .trim()
                  .toLowerCase(),
              ),
          ],
        );
        if (attempts.rows[0].n > 6) {
          await db.query("COMMIT");
          return res
            .status(429)
            .json({ error: "Try recovery again in 15 minutes." });
        }
        const pass = String(a.password || "");
        if (pass.length < 12 || pass.length > 256)
          throw Error("Use a password of 12 to 256 characters.");
        const salt = randomBytes(16).toString("hex"),
          password = (await scrypt(pass, salt, 64)).toString("hex"),
          next = randomBytes(24).toString("hex");
        const changed = await db.query(
          "UPDATE dentax_v2_staff SET salt=$1,password=$2,recovery=$3,otp=NULL,otp_pending=NULL WHERE email=$4 AND recovery=$5 AND NOT suspended RETURNING id",
          [
            salt,
            password,
            digest(next),
            String(a.email || "")
              .toLowerCase()
              .trim(),
            digest(String(a.recovery || "")),
          ],
        );
        if (!changed.rowCount) {
          await db.query("COMMIT");
          return res
            .status(400)
            .json({ error: "Recovery details were incorrect." });
        }
        await db.query("DELETE FROM dentax_v2_sessions WHERE staff=$1", [
          changed.rows[0].id,
        ]);
        await db.query("COMMIT");
        return res.json({ recovery: next });
      }
      if (!u) {
        await db.query("ROLLBACK");
        return res.status(401).json({ error: "Sign in to your practice." });
      }
      if (a.expectedActor && a.expectedActor !== u.id) {
        await db.query("ROLLBACK");
        return res.status(409).json({
          error: "Sign in as the staff member who recorded this entry.",
        });
      }
      const deviceToken = (req.headers.cookie || "").match(
        /(?:^|;\s*)dentax_offline=([a-f0-9]{64})(?:;|$)/,
      )?.[1];
      let offlineDevice =
        !!deviceToken &&
        (
          await db.query(
            "SELECT 1 FROM dentax_offline_devices WHERE token=$1 AND practice=$2 AND expires>now()",
            [digest(deviceToken), u.practice],
          )
        ).rowCount === 1;
      if (op === "offline-device") {
        if (!operational.includes(u.role) || typeof a.enabled !== "boolean")
          throw Error(
            "A practice owner or manager must authorise this device.",
          );
        if (deviceToken)
          await db.query(
            "DELETE FROM dentax_offline_devices WHERE token=$1 AND practice=$2",
            [digest(deviceToken), u.practice],
          );
        const next = a.enabled ? randomBytes(32).toString("hex") : "";
        if (next)
          await db.query(
            "INSERT INTO dentax_offline_devices VALUES($1,$2,$3,now()+interval '90 days')",
            [digest(next), u.practice, u.id],
          );
        offlineDevice = a.enabled;
        deviceCookie =
          "dentax_offline=" +
          next +
          "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" +
          (a.enabled ? 7776000 : 0);
      }
      if (op === "move" && a.offlineReplay && !offlineDevice)
        throw Error(
          "A manager must authorise this device in Settings before queued entries can synchronise.",
        );
      if (op === "delegation") {
        if (u.role !== "Owner") throw Error("Owner access required.");
        await db.query(
          "UPDATE dentax_v2_staff SET receive=$1,transfer=$2 WHERE id=$3 AND practice=$4 AND role='Dental nurse'",
          [!!a.receive, !!a.transfer, a.staff, u.practice],
        );
      }
      if (op === "locations") {
        if (u.role !== "Owner" || !Array.isArray(a.locations))
          throw Error("Owner access required.");
        const inventory = await readRecords(db, u.practice);
        if (a.locations.some((l) => !inventory.locations.includes(l)))
          throw Error("Choose an existing location.");
        const updated = await db.query(
          "UPDATE dentax_v2_staff SET allowed_locations=$1 WHERE practice=$2 AND id=$3 AND role IN ('Dentist','Dental nurse') RETURNING id",
          [a.locations, u.practice, a.staff],
        );
        if (!updated.rowCount)
          throw Error("Choose a clinical member of staff.");
      }
      if (op === "preferences") {
        if (
          u.role !== "Owner" ||
          !Array.isArray(a.kinds) ||
          a.kinds.some((k) => !alertKinds.includes(k))
        )
          throw Error("Owner access required.");
        await db.query(
          "UPDATE dentax_v2_staff SET alert_kinds=$1 WHERE id=$2 AND practice=$3",
          [a.kinds, a.staff, u.practice],
        );
      }
      if (op === "suspend") {
        if (u.role !== "Owner" || u.id === a.staff)
          throw Error("Choose another member of staff.");
        await db.query(
          "UPDATE dentax_v2_staff SET suspended=true WHERE practice=$1 AND id=$2",
          [u.practice, a.staff],
        );
        await db.query(
          "DELETE FROM dentax_v2_sessions WHERE staff IN(SELECT id FROM dentax_v2_staff WHERE id=$1 AND practice=$2)",
          [a.staff, u.practice],
        );
      }
      if (op === "unsuspend") {
        if (u.role !== "Owner" || u.id === a.staff)
          throw Error("Choose another member of staff.");
        await db.query(
          "UPDATE dentax_v2_staff SET suspended=false WHERE practice=$1 AND id=$2",
          [u.practice, a.staff],
        );
      }
      if (op === "logout") {
        await db.query("DELETE FROM dentax_v2_sessions WHERE token=$1", [
          digest(token),
        ]);
        await db.query("COMMIT");
        res.setHeader(
          "Set-Cookie",
          "dentax2=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0",
        );
        return res.json({});
      }
      let s = await readRecords(db, u.practice);
      const subscription = await billing(db, u, op);
      if (["checkout", "portal"].includes(op)) {
        await db.query("COMMIT");
        return res.json({ url: subscription.url });
      }
      if (
        !subscription.writable &&
        [
          "move",
          "document",
          "staff",
          "preferences",
          "offline-device",
          "delegation",
          "locations",
          "suspend",
          "unsuspend",
        ].includes(op)
      )
        throw Error(
          "Your subscription is read-only. The owner can manage billing in Settings.",
        );
      if (op === "invite") {
        if (!subscription.writable) throw Error("Subscription is read-only.");
        await invite(db, u, a.email, a.role, deliver);
      }
      let movement;
      if (op === "move") {
        const action = a.action;
        if (
          !action ||
          typeof action.id !== "string" ||
          !action.id.length ||
          action.id.length > 100
        )
          throw Error("A transaction reference is required.");
        assertMovementLocations(s, action, u);
        const signature = digest(JSON.stringify(canonical(action)));
        const previousOperation = (
          await db.query(
            "SELECT actor,signature,result FROM dentax_operations WHERE practice=$1 AND id=$2",
            [u.practice, action.id],
          )
        ).rows[0];
        if (previousOperation) {
          if (
            previousOperation.actor !== u.id ||
            previousOperation.signature !== signature
          )
            throw Error(
              "This transaction reference was already used for a different entry.",
            );
          movement = previousOperation.result;
        } else {
          const actor = publicUser(u);
          const lotIds =
            action.type === "Procedure"
              ? (action.lines || []).map((l) => l.lot)
              : [action.lot];
          const witnessRequired =
            ["Procedure", "Usage", "Chairside entry"].includes(action.type) &&
            lotIds.some(
              (id) =>
                s.materials.find(
                  (m) => m.id === s.lots.find((l) => l.id === id)?.material,
                )?.highRisk,
            );
          if (witnessRequired) {
            const witness = (
              await db.query(
                "SELECT * FROM dentax_v2_staff WHERE practice=$1 AND email=$2 AND id<>$3 AND NOT suspended",
                [
                  u.practice,
                  String(a.witness?.email || "")
                    .trim()
                    .toLowerCase(),
                  u.id,
                ],
              )
            ).rows[0];
            const valid =
              witness &&
              timingSafeEqual(
                await scrypt(
                  String(a.witness?.password || "").slice(0, 256),
                  witness.salt,
                  64,
                ),
                Buffer.from(witness.password, "hex"),
              ) &&
              (!operational.includes(witness.role) ||
                verifyOtp(openSecret(witness.otp), a.witness?.code)) &&
              (!witness.allowed_locations?.length ||
                lotIds.every((id) =>
                  witness.allowed_locations.includes(
                    s.lots.find((l) => l.id === id)?.location,
                  ),
                ));
            if (!valid)
              throw Error(
                "A second authorised staff member must confirm this entry.",
              );
            actor.witnessId = witness.id;
          }
          const previous = s;
          s = apply(s, action, actor);
          const posted = s.events.find((e) => e.id === action.id);
          movement = {
            id: posted.id,
            lot: posted.lot,
            balance: s.lots.find((l) => l.id === posted.lot)?.qty ?? null,
          };
          movement.balances = await project(db, u.practice, previous, s);
          await db.query(
            "UPDATE dentax_v2_practices SET state=$1 WHERE id=$2",
            [JSON.stringify(s), u.practice],
          );
          await mark(db, u.practice);
          await db.query(
            "INSERT INTO dentax_operations VALUES($1,$2,$3,$4,$5)",
            [u.practice, action.id, u.id, signature, JSON.stringify(movement)],
          );
        }
      }
      if (
        [
          "offline-device",
          "staff",
          "delegation",
          "locations",
          "preferences",
          "suspend",
          "unsuspend",
          "invite",
        ].includes(op)
      ) {
        await db.query(
          "INSERT INTO dentax_document_access(practice,staff,document,action) VALUES($1,$2,$3,$4)",
          [
            u.practice,
            u.id,
            String(
              op === "offline-device"
                ? a.enabled
                  ? "approved"
                  : "revoked"
                : a.staff || a.email || "",
            ),
            op,
          ],
        );
      }
      if (["document", "download"].includes(op)) {
        if (!operational.includes(u.role))
          throw Error("Manager access required.");
        if (op === "document") {
          if (!s.orders.some((o) => o.id === a.order))
            throw Error("Select an order.");
          if (
            typeof a.data !== "string" ||
            !/^[A-Za-z0-9+/]*={0,2}$/.test(a.data)
          )
            throw Error("Choose a valid PDF file.");
          const bytes = Buffer.from(a.data, "base64");
          if (
            bytes.length > 512000 ||
            bytes.subarray(0, 5).toString() !== "%PDF-" ||
            !bytes.subarray(-1024).toString().includes("%%EOF") ||
            /\/(?:JavaScript|JS|Launch|EmbeddedFile)\b/.test(
              bytes.toString("latin1"),
            )
          )
            throw Error("Choose a PDF of up to 500 KB.");
          await db.query(
            "INSERT INTO dentax_v2_docs(id,practice,reference,name,data,invoice_reference) VALUES($1,$2,$3,$4,$5,$6)",
            [
              randomUUID(),
              u.practice,
              a.order,
              String(a.name || "Invoice.pdf").slice(0, 150),
              bytes,
              String(a.invoiceReference || "")
                .trim()
                .slice(0, 150) || null,
            ],
          );
        } else {
          const file = (
            await db.query(
              "SELECT name,data FROM dentax_v2_docs WHERE practice=$1 AND id=$2",
              [u.practice, a.id],
            )
          ).rows[0];
          if (!file) throw Error("Document unavailable.");
          await db.query(
            "INSERT INTO dentax_document_access(practice,staff,document,action) VALUES($1,$2,$3,'download')",
            [u.practice, u.id, a.id],
          );
          await db.query("COMMIT");
          return res.json({
            data: file.data.toString("base64"),
            name: file.name,
          });
        }
      }
      const docs = operational.includes(u.role)
        ? (
            await db.query(
              "SELECT id,reference,name,invoice_reference FROM dentax_v2_docs WHERE practice=$1",
              [u.practice],
            )
          ).rows
        : [];
      const staff =
        u.role === "Owner"
          ? (
              await db.query(
                "SELECT id,name,email,role,suspended,alert_kinds,receive,transfer,allowed_locations FROM dentax_v2_staff WHERE practice=$1 ORDER BY name",
                [u.practice],
              )
            ).rows
          : [];
      await db.query("COMMIT");
      const cookies = [sessionCookie, deviceCookie].filter(Boolean);
      if (cookies.length) res.setHeader("Set-Cookie", cookies);
      res.json({
        state: {
          ...practiceView(s, u),
          offlineDevice,
          staff,
          docs,
          ...(operational.includes(u.role) ? { billing: subscription } : {}),
        },
        actor: publicUser(u),
        movement,
        recovery,
      });
    } catch (e) {
      if (db) await db.query("ROLLBACK").catch(() => {});
      res.status(e.code ? 503 : 400).json({
        error: e.code
          ? "Shared storage could not complete the request."
          : e.message,
      });
    } finally {
      db?.release();
    }
  };
}
export default createPracticeHandler();
