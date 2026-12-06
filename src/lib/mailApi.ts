export interface MailDomain {
  id: string;
  domain: string;
  isActive: boolean;
}

export interface TempAccount {
  id: string;
  address: string;
  token: string;
  createdAt: string;
}

export interface MailAddress {
  address: string;
  name: string;
}

export interface MailSummary {
  id: string;
  from: MailAddress;
  to: MailAddress[];
  subject: string;
  intro: string;
  seen: boolean;
  hasAttachments: boolean;
  size: number;
  createdAt: string;
}

export interface MailDetail extends MailSummary {
  text?: string;
  html?: string[];
  attachments?: {
    id: string;
    filename: string;
    contentType: string;
    size: number;
  }[];
}

const GM_DOMAINS: MailDomain[] = [
  { id: 'sharklasers.com', domain: 'sharklasers.com', isActive: true },
  { id: 'guerrillamailblock.com', domain: 'guerrillamailblock.com', isActive: true },
  { id: 'grr.la', domain: 'grr.la', isActive: true },
  { id: 'guerrillamail.com', domain: 'guerrillamail.com', isActive: true },
  { id: 'spam4.me', domain: 'spam4.me', isActive: true },
];

async function gmCall<T>(params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/gm?${qs}`);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Respon server tidak valid (HTTP ${res.status})`);
  }
  if (!res.ok) {
    const errObj = data as { error?: string } | null;
    throw new Error(errObj?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchDomains(): Promise<MailDomain[]> {
  return GM_DOMAINS;
}

export async function createTempAccount(
  customUsername?: string,
  preferredDomain?: string
): Promise<TempAccount> {
  const domain =
    preferredDomain && GM_DOMAINS.some((d) => d.domain === preferredDomain)
      ? preferredDomain
      : GM_DOMAINS[0].domain;

  const base = await gmCall<{
    email_addr: string;
    sid_token: string;
  }>({
    f: 'get_email_address',
    lang: 'en',
  });

  if (!base.sid_token || !base.email_addr) {
    throw new Error('Gagal membuat session email sementara.');
  }

  let finalUser = base.email_addr.split('@')[0];
  let sidToken = base.sid_token;

  if (customUsername && customUsername.trim().length > 0) {
    const cleanUser = customUsername
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 32);
    if (!cleanUser) {
      throw new Error('Username tidak valid. Gunakan huruf kecil atau angka.');
    }
    const updated = await gmCall<{
      email_addr: string;
      sid_token: string;
    }>({
      f: 'set_email_user',
      email_user: cleanUser,
      lang: 'en',
      sid_token: sidToken,
    });
    if (updated.sid_token) sidToken = updated.sid_token;
    if (updated.email_addr) finalUser = updated.email_addr.split('@')[0];
  }

  const address = `${finalUser}@${domain}`;

  return {
    id: `${finalUser}-${Date.now()}`,
    address,
    token: sidToken,
    createdAt: new Date().toISOString(),
  };
}

interface GmMailItem {
  mail_id: string;
  mail_from: string;
  mail_subject: string;
  mail_excerpt: string;
  mail_timestamp: string;
  mail_read: string;
  mail_size?: string;
}

export async function fetchMessages(token: string): Promise<MailSummary[]> {
  const data = await gmCall<{ list?: GmMailItem[] }>({
    f: 'get_email_list',
    offset: '0',
    sid_token: token,
  });

  const list = Array.isArray(data.list) ? data.list : [];
  return list.map((item) => {
    const ts = Number(item.mail_timestamp);
    const iso = !Number.isNaN(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString();
    return {
      id: String(item.mail_id),
      from: { address: item.mail_from || 'unknown', name: '' },
      to: [],
      subject: item.mail_subject || '(Tanpa Subjek)',
      intro: item.mail_excerpt || '',
      seen: item.mail_read === '1',
      hasAttachments: false,
      size: Number(item.mail_size) || 0,
      createdAt: iso,
    };
  });
}

export async function fetchMessageDetail(
  token: string,
  messageId: string
): Promise<MailDetail> {
  const item = await gmCall<{
    mail_id: string;
    mail_from: string;
    mail_subject: string;
    mail_excerpt?: string;
    mail_body?: string;
    mail_timestamp?: string;
    mail_read?: string;
    mail_size?: string;
  }>({
    f: 'fetch_email',
    email_id: messageId,
    sid_token: token,
  });

  const ts = Number(item.mail_timestamp);
  const iso = !Number.isNaN(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString();
  const bodyHtml = item.mail_body || '';

  return {
    id: String(item.mail_id || messageId),
    from: { address: item.mail_from || 'unknown', name: '' },
    to: [],
    subject: item.mail_subject || '(Tanpa Subjek)',
    intro: item.mail_excerpt || '',
    seen: true,
    hasAttachments: false,
    size: Number(item.mail_size) || bodyHtml.length,
    createdAt: iso,
    html: bodyHtml ? [bodyHtml] : [],
    text: stripHtml(bodyHtml),
  };
}

export async function deleteMessage(token: string, messageId: string): Promise<void> {
  const qs = new URLSearchParams({
    f: 'del_email',
    sid_token: token,
    'email_ids[]': messageId,
  }).toString();
  await fetch(`/api/gm?${qs}`);
}

export async function deleteAccount(token: string, address: string): Promise<void> {
  await gmCall<unknown>({
    f: 'forget_me',
    email_addr: address,
    sid_token: token,
  });
}

export function extractOtpCodes(subject: string, body: string): string[] {
  const combined = `${subject}\n${body}`;
  const matches = new Set<string>();

  const keywordRegex =
    /(?:otp|kode|code|verifikasi|verification|pin|token|passcode)[^\d]{0,20}(\d{4,8})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = keywordRegex.exec(combined)) !== null) {
    matches.add(m[1]);
  }

  if (matches.size === 0) {
    const sixDigit = /\b(\d{6})\b/g;
    while ((m = sixDigit.exec(combined)) !== null) {
      matches.add(m[1]);
    }
  }

  return Array.from(matches).slice(0, 3);
}
