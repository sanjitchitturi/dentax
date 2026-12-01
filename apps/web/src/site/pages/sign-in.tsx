import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Field, Pill, Section, Sheet, Type } from "../../ui";
import { api, messageOf } from "../../work/api";
import { Notice } from "../../work/fields";
import { LockIcon } from "../../work/icons";
import { errorProp, passphraseError, practiceCodeError } from "../validate";

export function SignInPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [code, setCode] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [errors, setErrors] = useState<{ code?: string; passphrase?: string }>(
    {},
  );
  const [summary, setSummary] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancel = false;
    void api("/api/session")
      .then(() => {
        if (!cancel) {
          localStorage.setItem("dentax-device", "1");
          navigate("/app", { replace: true });
        }
      })
      .catch(() => {
        if (!cancel) setChecking(false);
      });
    return () => {
      cancel = true;
    };
  }, [navigate]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const codeMessage = practiceCodeError(code);
    const passphraseMessage = passphraseError(passphrase);
    const next: { code?: string; passphrase?: string } = {};
    if (codeMessage) next.code = codeMessage;
    if (passphraseMessage) next.passphrase = passphraseMessage;
    setErrors(next);
    if (codeMessage || passphraseMessage) {
      setSummary("Some fields need attention.");
      document
        .getElementById(codeMessage ? "signin-code" : "signin-passphrase")
        ?.focus();
      return;
    }
    setPending(true);
    setSummary(null);
    try {
      await api("/api/devices/trust", {
        method: "POST",
        body: {
          code: code.trim().toUpperCase(),
          passphrase: passphrase.trim(),
        },
      });
      {
        localStorage.setItem("dentax-device", "1");
        navigate("/app", { replace: true });
      }
    } catch (caught) {
      setSummary(messageOf(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <Section band="mist" className="shared-signin" width="reading">
      <Sheet className="mx-auto max-w-[31rem] p-5 sm:p-8">
        <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-mist text-accent">
          <LockIcon />
        </span>
        <Type as="h1" variant="title">
          Sign in on a shared device
        </Type>
        <Type variant="body" tone="secondary" className="mt-2 mb-5">
          Enter the practice code and passphrase from your manager. Then choose
          your staff profile.
        </Type>
        {checking ? (
          <Type variant="body">Checking this browser.</Type>
        ) : (
          <form className="grid gap-5" noValidate onSubmit={onSubmit}>
            {summary ? <Notice tone="alert">{summary}</Notice> : null}
            <Field
              id="signin-code"
              label="Practice code"
              name="practice-code"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={40}
              mono
              value={code}
              hint="Use the practice code supplied by your manager."
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              {...(errorProp(errors.code) ?? {})}
            />
            <Field
              id="signin-passphrase"
              label="Practice passphrase"
              type="password"
              name="passphrase"
              autoComplete="current-password"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={200}
              value={passphrase}
              hint="Use the passphrase provided by your practice manager."
              onChange={(event) => setPassphrase(event.target.value)}
              {...(errorProp(errors.passphrase) ?? {})}
            />
            <Pill type="submit" disabled={pending}>
              {pending ? "Trusting this browser" : "Trust this browser"}
            </Pill>
          </form>
        )}
        <a href="/login" className="pill mt-3" data-variant="quiet">
          Sign in with email
        </a>
      </Sheet>
    </Section>
  );
}
