/** How the profile and the alerts switch are stored on the Supabase account (the same keys the website uses). */
type Meta = Record<string, unknown> | null | undefined;

export type ProfileFields = {
  userName?: string;
  contactNumber?: string;
  userInstitution?: string;
  program?: string;
  yearLevel?: string;
  researchTitle?: string;
  emailAlerts?: boolean;
};

export const profileToMetadata = (f: ProfileFields): Record<string, unknown> => {
  const data: Record<string, unknown> = {};
  if (f.userName !== undefined) {
    const [first = '', ...rest] = f.userName.trim().replace(/\s+/g, ' ').split(' ');
    Object.assign(data, { full_name: f.userName.trim(), first_name: first, middle_name: '', last_name: rest.join(' ') });
  }
  if (f.contactNumber !== undefined) data.contact_number = f.contactNumber;
  if (f.userInstitution !== undefined) data.university = f.userInstitution;
  if (f.program !== undefined) data.program = f.program;
  if (f.yearLevel !== undefined) data.year_level = f.yearLevel;
  if (f.researchTitle !== undefined) data.research_title = f.researchTitle;
  if (f.emailAlerts !== undefined) data.alerts_enabled = f.emailAlerts;
  return data;
};

const text = (v: unknown) => (typeof v === 'string' ? v : undefined);

/** Only the values the account really has; anything missing stays as this device had it. */
export const profileFromMetadata = (meta: Meta): ProfileFields => {
  const out: ProfileFields = {};
  if (!meta) return out;
  // The parts typed in Resync win: a Google sign-in refreshes full_name but never touches them.
  const first = text(meta.first_name);
  const name = first
    ? [first, text(meta.middle_name), text(meta.last_name)].filter(Boolean).join(' ')
    : text(meta.full_name) || text(meta.name);
  if (name) out.userName = name;
  const set = <K extends keyof ProfileFields>(key: K, value: ProfileFields[K]) => { if (value !== undefined) out[key] = value; };
  set('contactNumber', text(meta.contact_number));
  set('userInstitution', text(meta.university) ?? text(meta.school));
  set('program', text(meta.program));
  set('yearLevel', text(meta.year_level));
  set('researchTitle', text(meta.research_title));
  set('emailAlerts', typeof meta.alerts_enabled === 'boolean' ? meta.alerts_enabled : undefined);
  return out;
};
