import { useEffect, useMemo, useState } from 'react';
import { format, parseISO, isValid } from 'date-fns';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  FileCheck2,
  Link2,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { Card, SectionTitle } from './ui/Card';
import { Button } from './ui/Button';
import { KaioLogo } from './KaioLogo';
import { gatherPack } from '../lib/verificationPack';
import {
  assessShareLink,
  buildSignedVerifierShareUrl,
  buildVerifierShareUrl,
  decodeVerifierSummary,
  isExpiredVerifierSummary,
  isStaleVerifierSnapshot,
  summarisePack,
  verifierPayloadFromHash,
  verifierSnapshotAgeDays,
  verifyVerifierSummary,
  type VerifierShareSummary,
  type VerifierSignatureStatus,
} from '../lib/verifierShare';
import { qrEncode } from '../lib/qrCode';

/**
 * Verifier share link + QR (manager side, in Verify) and the read-only
 * verifier view (#/verifier-view?pack=…) the link opens. The QR is generated
 * offline in-app (src/lib/qrCode) — the summary is never sent to a
 * third-party QR service. Summary only: full record detail stays in the PDF.
 *
 * Honesty (audit H7): summaries are self-reported by the venue and Kaio has
 * not verified them — the verifier view says so in a banner above the
 * numbers. New links are device-signed (tamper-evidence + fingerprint
 * continuity, not proof the numbers are true); legacy unsigned links are
 * labelled unverified, and a failed signature hides the numbers entirely.
 */

function QrSvg({ text, label }: { text: string; label: string }) {
  const qr = useMemo(() => qrEncode(text), [text]);
  if (!qr) return null;
  const quiet = 4;
  const dim = qr.size + quiet * 2;
  let path = '';
  qr.modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    });
  });
  return (
    <svg
      viewBox={`0 0 ${dim} ${dim}`}
      role="img"
      aria-label={label}
      className="block h-auto w-full max-w-[240px]"
      style={{ background: '#ffffff', borderRadius: 12 }}
    >
      <rect width={dim} height={dim} fill="#ffffff" />
      <path d={path} fill="#0f172a" />
    </svg>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
}

/** Manager card: build a share link/QR for the selected Verify date range. */
export function VerifierShareCard({ from, to }: { from: string; to: string }) {
  const [link, setLink] = useState<{
    url: string;
    range: string;
    signed: boolean;
    fingerprint: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const range = `${from}..${to}`;
  const currentLink = link && link.range === range ? link : null;
  const current = currentLink?.url ?? null;
  const assessment = current ? assessShareLink(current) : null;
  const showQr = !!current && assessment?.qr !== 'too-long';

  const generate = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const summary = summarisePack(gatherPack(from, to));
      try {
        const url = await buildSignedVerifierShareUrl(summary);
        const fingerprint =
          decodeVerifierSummary(url.split('pack=')[1] ?? '')?.signature
            ?.fingerprint ?? null;
        setLink({ url, range, signed: true, fingerprint });
      } catch (e) {
        // Signing unavailable on this device/browser: fall back to an
        // unsigned link, but say so plainly — the verifier view labels
        // unsigned snapshots as unverified, and this card must not imply
        // otherwise. Any other failure (e.g. summary failed validation)
        // produces no link at all.
        if ((e as Error)?.name !== 'PayloadSigningUnavailableError') throw e;
        setLink({
          url: buildVerifierShareUrl(summary),
          range,
          signed: false,
          fingerprint: null,
        });
      }
      setCopied(false);
    } catch {
      setLink(null);
      setError(
        'This summary could not be turned into a share link. Check the business name and date range, then try again — or generate the Verification Pack PDF instead.',
      );
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!current) return;
    if (await copyText(current)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <Card size="lg" className="mb-4 min-w-0 max-w-full">
      <div className="flex items-center gap-2 min-w-0">
        <QrCode size={18} className="shrink-0" style={{ color: 'var(--navy)' }} />
        <p className="text-sm font-semibold min-w-0 break-words" style={{ color: 'var(--text)' }}>
          Verifier share link &amp; QR
        </p>
      </div>
      <p className="text-sm mt-1 break-words" style={{ color: 'var(--text-muted)' }}>
        A read-only, self-reported summary of this date range, encoded in the link itself —
        your verifier scans or opens it on their own phone, no login or cloud needed. The
        link is signed by this device so edits after generation are detectable; Kaio has
        not independently verified the numbers. Summary counts only; full record detail
        stays in the Verification Pack PDF.
      </p>
      <p
        className="mt-3 rounded-xl p-3 text-xs font-semibold leading-relaxed break-words"
        role="alert"
        style={{ background: 'var(--kaio-warning-bg, #fef3c7)', color: 'var(--kaio-warning-text, #92400e)' }}
      >
        Don’t hand your verifier your unlocked café tablet or phone to view this —
        the verifier view isn’t locked, and anyone holding the device could navigate
        back into manager screens and your records. Let them scan the QR or open the
        link on their own phone. If you must show it on this device, stay with them
        and lock the device afterwards.
      </p>
      {error && (
        <p className="text-sm mt-2 break-words" style={{ color: 'var(--kaio-red)' }}>
          {error}
        </p>
      )}

      {!current ? (
        <Button
          variant="secondary"
          size="md"
          icon={Link2}
          onClick={generate}
          disabled={busy}
          className="mt-3 max-w-full whitespace-normal break-words [&>svg]:shrink-0"
        >
          {busy ? 'Creating signed link…' : 'Create share link for this range'}
        </Button>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start min-w-0">
          <div className="w-full max-w-[240px] shrink-0">
            {showQr ? (
              <QrSvg text={current} label="QR code linking to the read-only verifier summary" />
            ) : (
              <div
                className="flex min-h-[120px] items-center justify-center rounded-xl p-4 text-center text-sm"
                style={{ background: 'var(--bg-alt)', color: 'var(--text-muted)' }}
              >
                Too long for a reliable QR — copy the link instead.
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1 w-full">
            <SectionTitle>Verifier link</SectionTitle>
            <p
              className="mt-1 break-all rounded-xl p-3 text-xs leading-relaxed"
              style={{ background: 'var(--bg-alt)', color: 'var(--text)' }}
            >
              {current}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="md" icon={copied ? Check : Copy} onClick={copy}>
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              <a
                href={current}
                target="_blank"
                rel="noreferrer"
                className="kbtn kbtn-secondary"
                style={{ minHeight: 48 }}
              >
                <Eye size={18} aria-hidden />
                Preview verifier view
              </a>
              <Button variant="ghost" size="md" onClick={generate} disabled={busy}>
                {busy ? 'Creating…' : 'Regenerate'}
              </Button>
            </div>
            {currentLink?.signed ? (
              <p className="mt-3 text-xs leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
                Signed by this device
                {currentLink.fingerprint && (
                  <>
                    {' '}· device fingerprint{' '}
                    <strong style={{ color: 'var(--text)' }}>{currentLink.fingerprint}</strong>
                  </>
                )}
                . Your verifier can compare that fingerprint with the one in the
                Verification Pack PDF or shown at the venue — a different fingerprint means
                the link was signed by a different device. The signature shows the summary
                was not changed after signing; it does not prove the numbers are true.
              </p>
            ) : (
              <p className="mt-3 text-xs leading-relaxed break-words" style={{ color: 'var(--kaio-orange)' }}>
                This device could not sign the link, so it is unsigned. The verifier view
                will label it unverified — anyone with the link format could create or edit
                an unsigned summary. Prefer the Verification Pack PDF for a visit.
              </p>
            )}
            {assessment?.caveat && (
              <p className="mt-3 text-xs leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
                {assessment.caveat}
              </p>
            )}
            <p className="mt-2 text-xs leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
              This is a snapshot from when you tapped Create — it does not update as you add
              records, so regenerate before a visit. The link expires 14 days after it is
              created and is labelled expired after that. Anyone with the link can read the
              summary, so share it only with your verifier.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Read-only verifier view (#/verifier-view?pack=…)                    */
/* ------------------------------------------------------------------ */

function fmtDay(iso: string): string {
  const d = parseISO(iso);
  return isValid(d) ? format(d, 'd MMM yyyy') : iso;
}

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <div className="verify-stat min-w-0">
      <span className="verify-stat-num max-w-full break-words text-center" style={{ color }}>
        {value}
      </span>
      <span className="verify-stat-lbl max-w-full break-words leading-tight">{label}</span>
    </div>
  );
}

function SummaryBody({ summary }: { summary: VerifierShareSummary }) {
  const generated = parseISO(summary.generatedAt);
  return (
    <>
      <Card size="lg" className="mb-4 min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 min-w-0">
          <p className="text-sm font-semibold flex-1 min-w-[10rem] break-words" style={{ color: 'var(--text)' }}>
            {fmtDay(summary.from)} – {fmtDay(summary.to)}
          </p>
          <span className="status-badge badge-info ml-auto max-w-full shrink-0 whitespace-normal! break-words text-center leading-tight">
            {summary.business}
          </span>
        </div>
        <div className="verify-stats-row min-w-0">
          <Stat value={summary.totalRecords} label="Total records" color="var(--text)" />
          <Stat value={summary.correctiveActions} label="Corrective" color="var(--kaio-purple)" />
          <Stat value={summary.reviewsOverdue} label="Overdue" color="var(--kaio-red)" />
          <Stat value={summary.missingDaysTotal} label="Missing days" color="var(--kaio-orange)" />
        </div>
        <p className="text-xs mt-3 break-words" style={{ color: 'var(--text-muted)' }}>
          Audit trail entries: {summary.auditEntries} · Closed days (excluded):{' '}
          {summary.closedDaysTotal}
          {isValid(generated) && (
            <> · Snapshot generated {format(generated, 'd MMM yyyy HH:mm')}</>
          )}
        </p>
      </Card>

      <Card size="lg" className="mb-4 min-w-0 max-w-full">
        <SectionTitle className="mb-3 break-words">Records in this period</SectionTitle>
        <div className="space-y-2 min-w-0">
          {summary.sections.map((s) => (
            <div key={s.label} className="verify-row flex-wrap min-w-0">
              <FileCheck2 size={18} className="shrink-0" style={{ color: 'var(--text-faint)' }} />
              <span className="verify-row-label min-w-[7rem] break-words leading-snug">{s.label}</span>
              {s.detail && (
                <span className="verify-row-detail min-w-0 break-words leading-snug">{s.detail}</span>
              )}
              <span className="verify-row-count shrink-0">{s.count}</span>
            </div>
          ))}
        </div>
      </Card>

      {summary.missingDaysTotal > 0 && (
        <Card size="lg" className="mb-4 min-w-0 max-w-full">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={18} className="shrink-0" style={{ color: 'var(--kaio-orange)' }} />
            <p className="text-sm font-semibold min-w-0 break-words" style={{ color: 'var(--text)' }}>
              {summary.missingDaysTotal} day{summary.missingDaysTotal > 1 ? 's' : ''} with no
              temperature or diary records
            </p>
          </div>
          <p className="text-sm mt-2 break-words" style={{ color: 'var(--text-muted)' }}>
            {summary.missingDays.join(', ')}
            {summary.missingDaysTotal > summary.missingDays.length &&
              ` …and ${summary.missingDaysTotal - summary.missingDays.length} more`}
          </p>
        </Card>
      )}
    </>
  );
}

/**
 * Prominent honesty banner shown above every verifier summary (audit H7).
 * The numbers are the venue's own claim — Kaio branding must never imply
 * Kaio checked them.
 */
function SelfReportedBanner() {
  return (
    <Card size="lg" className="mb-4 min-w-0 max-w-full">
      <div className="flex items-start gap-2 min-w-0">
        <AlertTriangle
          size={20}
          className="shrink-0 mt-0.5"
          style={{ color: 'var(--kaio-orange)' }}
        />
        <p className="text-sm font-semibold leading-relaxed break-words" style={{ color: 'var(--text)' }}>
          Self-reported by the venue — not independently verified by Kaio. Cross-check
          against the device or verification PDF.
        </p>
      </div>
    </Card>
  );
}

function SignatureStatusBanner({
  summary,
  status,
}: {
  summary: VerifierShareSummary;
  status: VerifierSignatureStatus | 'checking';
}) {
  const generated = parseISO(summary.generatedAt);
  const generatedText = isValid(generated)
    ? format(generated, 'd MMM yyyy HH:mm')
    : summary.generatedAt;
  const stale = isStaleVerifierSnapshot(summary);
  const ageDays = verifierSnapshotAgeDays(summary);
  const expired = status === 'expired' || isExpiredVerifierSummary(summary);
  const expires = summary.expiresAt ? parseISO(summary.expiresAt) : null;
  const expiresText = expires && isValid(expires)
    ? format(expires, 'd MMM yyyy HH:mm')
    : summary.expiresAt;
  return (
    <Card size="lg" className="mb-4 min-w-0 max-w-full">
      {status === 'expired' && (
        <div className="flex items-start gap-2 min-w-0">
          <AlertTriangle
            size={20}
            className="shrink-0 mt-0.5"
            style={{ color: 'var(--kaio-orange)' }}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
              Expired snapshot — this link has passed its expiry date.
            </p>
            <p className="text-sm mt-1 leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
              The signature is valid and the summary has not been changed since it was
              signed on {generatedText}, but it expired {expiresText}. Records may have
              changed since. Ask the venue for a fresh signed link or the Verification
              Pack PDF before relying on these numbers.
            </p>
          </div>
        </div>
      )}
      {status === 'valid' && (
        <div className="flex items-start gap-2 min-w-0">
          <ShieldCheck size={20} className="shrink-0 mt-0.5" style={{ color: 'var(--text)' }} />
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
              Signature valid — this snapshot has not been changed since it was signed.
            </p>
            <p className="text-sm mt-1 leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
              Generated {generatedText}
              {summary.signature && (
                <>
                  {' '}· signing device fingerprint{' '}
                  <strong style={{ color: 'var(--text)' }}>
                    {summary.signature.fingerprint}
                  </strong>
                </>
              )}
              . Compare that fingerprint with the one in the verification PDF pack or
              shown at the venue: a match means the same device signed both. A signature
              proves tamper-evidence and same-device continuity only — it does not prove
              the numbers below are true.
            </p>
          </div>
        </div>
      )}
      {status === 'unsigned' && (
        <div className="flex items-start gap-2 min-w-0">
          <AlertTriangle
            size={20}
            className="shrink-0 mt-0.5"
            style={{ color: 'var(--kaio-orange)' }}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
              Unsigned snapshot — treat these numbers as unverified.
            </p>
            <p className="text-sm mt-1 leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
              This link has no device signature (it may be an older link), so anyone could
              have created or edited this summary. It claims to have been generated{' '}
              {generatedText}, but that time is part of the unsigned data. Ask the venue
              for a fresh signed link or the Verification Pack PDF.
            </p>
          </div>
        </div>
      )}
      {status === 'checking' && (
        <p className="text-sm break-words" style={{ color: 'var(--text-muted)' }}>
          Checking this snapshot&rsquo;s signature…
        </p>
      )}
      {status === 'valid' && expiresText && (
        <p className="text-sm mt-2 leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
          This link expires {expiresText}.
        </p>
      )}
      {!summary.expiresAt && status !== 'checking' && status !== 'invalid' && (
        <p className="text-sm mt-2 leading-relaxed break-words" style={{ color: 'var(--kaio-orange)' }}>
          Legacy link — issued before link expiry existed, so it has no expiry date.
          Ask the venue for a fresh link before relying on it.
        </p>
      )}
      {expired && status === 'unsigned' && (
        <p className="text-sm mt-2 leading-relaxed break-words" style={{ color: 'var(--kaio-orange)' }}>
          This link is also past its expiry date ({expiresText}).
        </p>
      )}
      {stale && !expired && status !== 'checking' && (
        <p className="text-sm mt-2 leading-relaxed break-words" style={{ color: 'var(--kaio-orange)' }}>
          This snapshot is {ageDays} days old — records may have changed since it was
          generated. Ask the venue for a fresh snapshot before relying on it.
        </p>
      )}
    </Card>
  );
}

export function VerifierView() {
  const decoded = useMemo(
    () =>
      typeof window === 'undefined'
        ? null
        : verifierPayloadFromHash(window.location.hash),
    [],
  );
  const summary = decoded?.summary ?? null;
  const hasPayload =
    typeof window !== 'undefined' &&
    /[?&](pack|p)=|verifier-view\//.test(window.location.hash);
  const [status, setStatus] = useState<VerifierSignatureStatus | 'checking'>(
    decoded?.signed ? 'checking' : 'unsigned',
  );

  useEffect(() => {
    if (!decoded?.signed) return;
    let cancelled = false;
    verifyVerifierSummary(decoded.summary).then((result) => {
      if (!cancelled) setStatus(result);
    });
    return () => {
      cancelled = true;
    };
  }, [decoded]);

  return (
    <div className="min-h-dvh" style={{ background: 'var(--bg)' }}>
      <div className="w-full min-w-0 max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-10">
        <div className="flex items-center justify-between gap-3 mb-5 min-w-0">
          <KaioLogo />
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold shrink-0"
            style={{ background: 'var(--bg-alt)', color: 'var(--text-muted)' }}
          >
            <Eye size={14} aria-hidden /> Read-only
          </span>
        </div>
        <h1 className="text-xl font-semibold tracking-tight mb-3 break-words" style={{ color: 'var(--text)' }}>
          Verification summary
        </h1>
        {summary && <SelfReportedBanner />}
        <p className="text-sm mb-5 break-words" style={{ color: 'var(--text-muted)' }}>
          {summary && status !== 'invalid'
            ? `${summary.business} — food safety records summary supplied by the venue. This is a snapshot, not live data, and nothing here can be edited. Ask the business for the full Verification Pack PDF for record-level detail.`
            : summary
              ? 'This snapshot failed its signature check, so its contents are not shown.'
              : hasPayload
                ? 'This verifier link could not be read: the summary is missing, cut short, oversized, or contains values outside the accepted range, so it was rejected rather than displayed. Ask the business to resend the full link or QR code, or to provide the Verification Pack PDF.'
                : 'This verifier link is missing its summary. Ask the business to resend the full link or QR code.'}
        </p>

        {summary && status === 'invalid' ? (
          <Card size="lg" className="min-w-0 max-w-full text-center">
            <AlertTriangle size={32} className="mx-auto mb-2" style={{ color: 'var(--kaio-red)' }} />
            <p className="text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
              Invalid signature — do not trust this summary.
            </p>
            <p className="text-sm mt-2 leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
              The summary in this link does not match its device signature: it was changed
              after signing, or the signature does not belong to it. Its numbers are hidden
              rather than shown as trustworthy. Ask the venue to generate a fresh signed
              link on their device, and cross-check against the device or verification PDF.
            </p>
          </Card>
        ) : summary ? (
          <>
            <SignatureStatusBanner summary={summary} status={status} />
            {status !== 'checking' && <SummaryBody summary={summary} />}
          </>
        ) : (
          <Card size="lg" className="min-w-0 max-w-full text-center">
            <ShieldCheck size={32} className="mx-auto mb-2" style={{ color: 'var(--text-faint)' }} />
            <p className="text-sm break-words" style={{ color: 'var(--text-muted)' }}>
              No summary could be read from this link.
            </p>
          </Card>
        )}

        <p className="mt-8 text-[11px] font-medium tracking-wide" style={{ color: 'var(--text-faint)' }}>
          © {new Date().getFullYear()} Kaio — Food Safety. Made Simple.
        </p>
      </div>
    </div>
  );
}
