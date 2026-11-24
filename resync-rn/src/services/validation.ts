const EMAIL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]*[A-Za-z0-9])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const GMAIL_TYPOS = new Set(['gmial.com', 'gmai.com', 'gmal.com', 'gamil.com', 'gmaill.com', 'gmail.co', 'gmail.con', 'gmail.cm', 'gmail.om', 'gmail.comm', 'gmail.cim', 'gmail.vom', 'gmail.xom', 'gmail.coom', 'gmailcom.com', 'gmail.gmail.com', 'gnail.com', 'gmeil.com']);

export function emailError(value: string): string {
  const email = value.trim();
  if (!email) { return 'Enter your email address.'; }
  if (/\s/.test(email) || !EMAIL_RE.test(email) || email.includes('..') || email.length > 254) { return 'Enter a valid email address, like name@gmail.com.'; }
  const [local, domain] = [email.slice(0, email.lastIndexOf('@')), email.slice(email.lastIndexOf('@') + 1).toLowerCase()];
  if (local.length > 64) { return 'That email address is too long.'; }
  if (GMAIL_TYPOS.has(domain)) { return 'Did you mean gmail.com?'; }
  if (domain === 'gmail.com') {
    const name = local.split('+')[0];
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9.]*[A-Za-z0-9])$/.test(name) || name.length < 6 || name.length > 30) { return 'That does not look like a valid Gmail address.'; }
  }
  return '';
}
