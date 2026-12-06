import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Code,
  Copy,
  Flame,
  Inbox,
  KeyRound,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  createTempAccount,
  deleteAccount,
  deleteMessage,
  extractOtpCodes,
  fetchDomains,
  fetchMessageDetail,
  fetchMessages,
  type MailDetail,
  type MailDomain,
  type MailSummary,
  type TempAccount,
} from './lib/mailApi';

const ACCOUNTS_KEY = 'n3on_tempmail_accounts_v2';

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}d lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}j lalu`;
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export default function App() {
  const [accounts, setAccounts] = useState<TempAccount[]>(() => {
    try {
      const saved = localStorage.getItem(ACCOUNTS_KEY);
      if (saved) return JSON.parse(saved) as TempAccount[];
    } catch {
      // ignore corrupted storage
    }
    return [];
  });

  const [activeId, setActiveId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(ACCOUNTS_KEY);
      if (saved) {
        const list = JSON.parse(saved) as TempAccount[];
        return list[0]?.id ?? null;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const [domains, setDomains] = useState<MailDomain[]>([]);
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<MailDetail | null>(null);
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');

  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customUser, setCustomUser] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const didInitRef = useRef(false);

  const activeAccount = accounts.find((a) => a.id === activeId) ?? accounts[0] ?? null;

  useEffect(() => {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  }, [accounts]);

  const copyValue = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedText(val);
      setTimeout(() => setCopiedText((prev) => (prev === val ? null : prev)), 1800);
    } catch {
      // fallback ignored
    }
  };

  const handleCreateAccount = useCallback(
    async (username?: string, domain?: string) => {
      setError(null);
      setLoadingCreate(true);
      try {
        const created = await createTempAccount(username, domain);
        setAccounts((prev) => [created, ...prev]);
        setActiveId(created.id);
        setMessages([]);
        setSelectedMsgId(null);
        setSelectedDetail(null);
        setShowCustomForm(false);
        setCustomUser('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membuat email sementara.');
      } finally {
        setLoadingCreate(false);
      }
    },
    []
  );

  // Load domains & auto-create first inbox ONCE (guards React StrictMode double mount)
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;

    void (async () => {
      try {
        const list = await fetchDomains();
        setDomains(list);
        if (list[0]) setCustomDomain(list[0].domain);
        if (accounts.length === 0) {
          await handleCreateAccount(undefined, list[0]?.domain);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat domain.');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshInbox = useCallback(
    async (silent = false) => {
      if (!activeAccount) return;
      if (!silent) setLoadingInbox(true);
      try {
        const list = await fetchMessages(activeAccount.token);
        setMessages(list);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Gagal memuat inbox.');
        }
      } finally {
        if (!silent) setLoadingInbox(false);
      }
    },
    [activeAccount]
  );

  useEffect(() => {
    if (!activeAccount) return;
    setSelectedMsgId(null);
    setSelectedDetail(null);
    void refreshInbox(false);
  }, [activeAccount, refreshInbox]);

  // Auto-poll every 8 seconds (skips when tab is hidden)
  useEffect(() => {
    if (!autoRefresh || !activeAccount) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void refreshInbox(true);
    }, 8000);
    return () => clearInterval(timer);
  }, [autoRefresh, activeAccount, refreshInbox]);

  const handleOpenMessage = async (msg: MailSummary) => {
    if (!activeAccount) return;
    setSelectedMsgId(msg.id);
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await fetchMessageDetail(activeAccount.token, msg.id);
      setSelectedDetail(detail);
      setViewMode(detail.html && detail.html.length > 0 ? 'html' : 'text');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka isi email.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeAccount) return;
    try {
      await deleteMessage(activeAccount.token, msgId);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      if (selectedMsgId === msgId) {
        setSelectedMsgId(null);
        setSelectedDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus pesan.');
    }
  };

  const handleBurnAccount = async () => {
    if (!activeAccount) return;
    try {
      await deleteAccount(activeAccount.token, activeAccount.address);
    } catch {
      // tetap hapus dari daftar lokal meski sudah kadaluarsa di server
    }
    const remaining = accounts.filter((a) => a.id !== activeAccount.id);
    setAccounts(remaining);
    setActiveId(remaining[0]?.id ?? null);
    setMessages([]);
    setSelectedMsgId(null);
    setSelectedDetail(null);
    if (remaining.length === 0) {
      void handleCreateAccount();
    }
  };

  const otpCodes = selectedDetail
    ? extractOtpCodes(
        selectedDetail.subject || '',
        selectedDetail.text || (selectedDetail.html ?? []).join('\n')
      )
    : [];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* HEADER */}
      <header className="border-b border-zinc-800 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white">
                N3ON Temp Mail
              </h1>
              <p className="text-xs text-zinc-400">
                Email sekali pakai real-time &bull; Auto OTP Detector
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-cyan-400"
              />
              Auto-refresh (8d)
            </label>

            <button
              type="button"
              onClick={() => void refreshInbox(false)}
              disabled={loadingInbox || !activeAccount}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingInbox ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* ACTIVE EMAIL CARD */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wider text-zinc-400">
                Alamat Email Sementara Aktif
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 font-mono text-sm text-cyan-300 sm:text-base">
                  {loadingCreate && !activeAccount ? (
                    <span className="inline-flex items-center gap-2 text-zinc-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Membuat alamat email...
                    </span>
                  ) : (
                    <span className="truncate">{activeAccount?.address || '-'}</span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => activeAccount && void copyValue(activeAccount.address)}
                  disabled={!activeAccount}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-50"
                >
                  {copiedText === activeAccount?.address ? (
                    <>
                      <Check className="h-4 w-4" />
                      Tersalin!
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Salin Email
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCreateAccount()}
                disabled={loadingCreate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
              >
                {loadingCreate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                )}
                Acak Baru
              </button>

              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Custom Nama
              </button>

              <button
                type="button"
                onClick={() => void handleBurnAccount()}
                disabled={!activeAccount}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                title="Hapus akun ini permanen"
              >
                <Flame className="h-3.5 w-3.5" />
                Burn
              </button>
            </div>
          </div>

          {/* CUSTOM USERNAME FORM */}
          {showCustomForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateAccount(customUser, customDomain);
              }}
              className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
            >
              <input
                type="text"
                required
                placeholder="username (huruf kecil/angka)"
                value={customUser}
                onChange={(e) => setCustomUser(e.target.value)}
                className="min-w-[180px] flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-cyan-400 focus:outline-none"
              />
              <span className="text-xs text-zinc-500">@</span>
              <select
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              >
                {domains.map((d) => (
                  <option key={d.id} value={d.domain}>
                    {d.domain}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={loadingCreate}
                className="rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-300 disabled:opacity-50"
              >
                Buat Alamat
              </button>
            </form>
          )}

          {/* SAVED ACCOUNTS SWITCHER */}
          {accounts.length > 1 && (
            <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-zinc-800 pt-3">
              <span className="mr-1 text-[11px] text-zinc-500">Inbox tersimpan:</span>
              {accounts.map((acc) => {
                const isCurrent = acc.id === activeAccount?.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setActiveId(acc.id)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition ${
                      isCurrent
                        ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40'
                        : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {acc.address}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* SPLIT INBOX + READER */}
        <section className="grid min-h-[480px] gap-4 lg:grid-cols-[340px_1fr]">
          {/* INBOX LIST */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                <Inbox className="h-4 w-4 text-cyan-400" />
                Kotak Masuk ({messages.length})
              </h2>
              {autoRefresh && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Live
                </span>
              )}
            </div>

            <div className="flex-1 divide-y divide-zinc-800/80 overflow-y-auto">
              {messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center">
                  <Mail className="mb-3 h-8 w-8 text-zinc-700" />
                  <p className="text-sm font-medium text-zinc-400">Belum ada email masuk</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Kirim email ke alamat di atas — inbox otomatis cek setiap 5 detik.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const selected = msg.id === selectedMsgId;
                  return (
                    <div
                      key={msg.id}
                      onClick={() => void handleOpenMessage(msg)}
                      className={`group flex cursor-pointer items-start justify-between gap-2 px-4 py-3.5 transition ${
                        selected ? 'bg-cyan-500/10' : 'hover:bg-zinc-800/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-white">
                            {msg.from.name || msg.from.address}
                          </p>
                          <span className="shrink-0 text-[10px] text-zinc-500">
                            {formatRelativeTime(msg.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-cyan-200">
                          {msg.subject || '(Tanpa Subjek)'}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">
                          {msg.intro || '...'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteMessage(msg.id);
                        }}
                        className="rounded p-1 text-zinc-600 opacity-0 hover:text-rose-400 group-hover:opacity-100"
                        title="Hapus email"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* MESSAGE READER */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            {loadingDetail ? (
              <div className="flex flex-1 items-center justify-center text-sm text-zinc-400">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-cyan-400" />
                Membuka email...
              </div>
            ) : !selectedDetail ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <Inbox className="mb-3 h-10 w-10 text-zinc-800" />
                <p className="text-sm text-zinc-400">Pilih email di sebelah kiri untuk membaca isinya</p>
              </div>
            ) : (
              <>
                <div className="border-b border-zinc-800 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="text-base font-semibold text-white">
                      {selectedDetail.subject || '(Tanpa Subjek)'}
                    </h2>
                    <div className="flex items-center gap-1.5">
                      {selectedDetail.html && selectedDetail.html.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setViewMode((m) => (m === 'html' ? 'text' : 'html'))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                        >
                          <Code className="h-3 w-3" />
                          {viewMode === 'html' ? 'Mode Teks' : 'Mode HTML'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteMessage(selectedDetail.id)}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-rose-400"
                        title="Hapus email"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
                    <span>
                      Dari:{' '}
                      <strong className="text-zinc-200">
                        {selectedDetail.from.name
                          ? `${selectedDetail.from.name} <${selectedDetail.from.address}>`
                          : selectedDetail.from.address}
                      </strong>
                    </span>
                    <span>
                      Waktu: {new Date(selectedDetail.createdAt).toLocaleString('id-ID')}
                    </span>
                  </div>

                  {/* AUTO DETECTED OTP CODES */}
                  {otpCodes.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                        <KeyRound className="h-3.5 w-3.5" />
                        Kode OTP terdeteksi:
                      </span>
                      {otpCodes.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => void copyValue(code)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-2.5 py-1 font-mono text-xs font-bold text-zinc-950 hover:bg-emerald-300"
                        >
                          {code}
                          {copiedText === code ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedDetail.attachments && selectedDetail.attachments.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {selectedDetail.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                        >
                          <Paperclip className="h-3 w-3" />
                          {att.filename} ({Math.round(att.size / 1024)} KB)
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex-1 bg-white">
                  {viewMode === 'html' &&
                  selectedDetail.html &&
                  selectedDetail.html.length > 0 ? (
                    <iframe
                      title="Email Body"
                      sandbox="allow-popups allow-popups-to-escape-sandbox"
                      srcDoc={selectedDetail.html.join('\n')}
                      className="h-[420px] w-full border-0 bg-white"
                    />
                  ) : (
                    <pre className="h-[420px] overflow-auto whitespace-pre-wrap bg-zinc-950 p-5 font-sans text-sm leading-relaxed text-zinc-200">
                      {selectedDetail.text || selectedDetail.intro || '(Email kosong)'}
                    </pre>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
