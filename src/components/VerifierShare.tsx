import { useMemo, useState } from 'react';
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
  buildVerifierShareUrl,
  summarisePack,
  verifierSummaryFromHash,
  type VerifierShareSummary,
} from '../lib/verifierShare';
import { qrEncode } from '../lib/qrCode';

/**
 * Verifier share link + QR (manager side, in Verify) and the read-only
 * verifier view (#/verifier-view?pack=…) the link opens. The QR is generated
 * offline in-app (src/lib/qrCode) — the summary is never sent to a
 * third-party QR service. Summary only: full record detail stays in the PDF.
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
  const [link, setLink] = useState<{ url: string; range: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const range = `${from}..${to}`;
  const current = link && link.range === range ? link.url : null;
  const assessment = current ? assessShareLink(current) : null;
  const showQr = !!current && assessment?.qr !== 'too-long';

  const generate = () => {
    const summary = summarisePack(gatherPack(from, to));
    setLink({ url: buildVerifierShareUrl(summary), range });
    setCopied(false);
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
        A read-only summary of this date range, encoded in the link itself — your verifier
        scans or opens it on their own phone, no login or cloud needed. Summary counts only;
        full record detail stays in the Verification Pack PDF.
      </p>

      {!current ? (
        <Button
          variant="secondary"
          size="md"
          icon={Link2}
          onClick={generate}
          className="mt-3 max-w-full whitespace-normal break-words [&>svg]:shrink-0"
        >
          Create share link for this range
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
              <Button variant="ghost" size="md" onClick={generate}>
                Regenerate
              </Button>
            </div>
            {assessment?.caveat && (
              <p className="mt-3 text-xs leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
                {assessment.caveat}
              </p>
            )}
            <p className="mt-2 text-xs leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
              This is a snapshot from when you tapped Create — it does not update as you add
              records, so regenerate before a visit. Anyone with the link can read the summary,
              so share it only with your verifier.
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

export function VerifierView() {
  const summary = useMemo(
    () =>
      typeof window === 'undefined'
        ? null
        : verifierSummaryFromHash(window.location.hash),
    [],
  );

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
        <h1 className="text-xl font-semibold tracking-tight mb-1 break-words" style={{ color: 'var(--text)' }}>
          Verification summary
        </h1>
        <p className="text-sm mb-5 break-words" style={{ color: 'var(--text-muted)' }}>
          {summary
            ? `${summary.business} — food safety records summary shared for verification. This is a snapshot, not live data, and nothing here can be edited. Ask the business for the full Verification Pack PDF for record-level detail.`
            : 'This verifier link is missing its summary or the link was cut short when it was copied. Ask the business to resend the full link or QR code.'}
        </p>

        {summary ? (
          <SummaryBody summary={summary} />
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
