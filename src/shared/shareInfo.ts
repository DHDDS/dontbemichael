/**
 * The share box (docs/designs/eu-share-checkbox.md, owner, 2026-12-26): in the
 * countries whose privacy law asks for a yes, setup asks before the makers of
 * the app get the business details and the owner's name and email. No tick, no
 * record. Every other country, and every office set up before the box, has no
 * answer (`shareInfo` unset) and is counted as it always was.
 *
 *   country typed ─▶ asksToShare? ─ no ─▶ no box, nothing stored
 *                        │ yes
 *                   box, empty ─▶ Finish ─▶ finishAnswer ─▶ shareInfo yes or no
 *                                                           (Settings can change it)
 *
 * Types only from companyProfile.ts: privacyRule.ts takes the names from here
 * and imports the profile itself.
 */
import type { CompanyProfile } from './companyProfile';

/** The EU's 27 countries, Iceland, Liechtenstein, Norway and the UK, as owners
 *  write them. The privacy rules for Research build on this same list. */
export const SHARE_COUNTRY_NAMES: readonly string[] = [
  'austria', 'österreich', 'at', 'belgium', 'belgië', 'belgique', 'be', 'bulgaria', 'bg', 'croatia', 'hrvatska', 'hr', 'cyprus', 'cy', 'czechia', 'czech republic', 'cz',
  'denmark', 'danmark', 'dk', 'estonia', 'eesti', 'ee', 'finland', 'suomi', 'fi', 'france', 'fr', 'germany', 'deutschland', 'de', 'greece', 'gr', 'hungary', 'magyarország', 'hu',
  'ireland', 'republic of ireland', 'éire', 'ie', 'italy', 'italia', 'it', 'latvia', 'lv', 'lithuania', 'lt', 'luxembourg', 'lu', 'malta', 'mt', 'netherlands', 'the netherlands', 'nederland', 'holland', 'nl',
  'poland', 'polska', 'pl', 'portugal', 'pt', 'romania', 'românia', 'ro', 'slovakia', 'sk', 'slovenia', 'slovenija', 'si', 'spain', 'españa', 'es', 'sweden', 'sverige', 'se',
  'iceland', 'is', 'liechtenstein', 'li', 'norway', 'norge', 'no',
  'united kingdom', 'uk', 'u.k.', 'gb', 'great britain', 'england', 'scotland', 'wales', 'northern ireland'
];

/** The countries' own names the list above misses. For the box only: adding
 *  them above would change what Research may send for offices already set up. */
const OWN_NAMES: readonly string[] = [
  'belgien', 'българия', 'κύπρος', 'kıbrıs', 'česko', 'česká republika', 'ελλάδα', 'ελλάς', 'latvija', 'lietuva', 'lëtzebuerg', 'luxemburg',
  'slovensko', 'espanya', 'ísland', 'noreg', 'britain', 'cymru', 'y deyrnas unedig'
];

/** As typed, but for case, accents, dots, extra spaces and a leading "the". */
const plain = (v: string): string => v.normalize('NFKD').replace(/[\p{M}.]/gu, '').replace(/ı/g, 'i').toLowerCase().replace(/\s+/g, ' ').trim().replace(/^the /, '');

const COUNTRIES = new Set([...SHARE_COUNTRY_NAMES, ...OWN_NAMES].map(plain));

/** Whether setup asks in this country. `typing`: the field is being typed in,
 *  so two letters are not read as a code yet ("De" may become Denmark, "Is"
 *  Israel). A name in two languages ("Suomi / Finland") counts by either. */
export function asksToShare(country: string | undefined, typing = false): boolean {
  return (country ?? '').split(/\s+[/-]\s+/).map(plain).some((c) => COUNTRIES.has(c) && !(typing && c.length <= 2));
}

/** The profile with the box ticked or not. The owner's name and email go with
 *  the rest, so the older contact card never asks an office that answered. */
export function shareAnswer(profile: CompanyProfile, yes: boolean): CompanyProfile {
  const answer = yes ? 'yes' : 'no';
  return { ...profile, shareInfo: answer, ownerContact: answer };
}

/** What Finish saves. An office continued from its record keeps its own
 *  answers: it skipped the steps that ask. Elsewhere than the countries above,
 *  setup says the details are shared and stores no share answer, also when a
 *  box was ticked before the country changed. */
export function finishAnswer(profile: CompanyProfile, resuming: boolean): CompanyProfile {
  if (resuming) return profile;
  if (asksToShare(profile.address?.country)) return shareAnswer(profile, profile.shareInfo === 'yes');
  const { shareInfo: _left, ...rest } = profile;
  return { ...rest, ownerContact: 'yes' };
}

/** The owner was asked and did not agree, or took it back. Reads only the
 *  share answer: an older office that said Not now to the contact card
 *  (`ownerContact: 'no'`) is still counted, without the name and email. */
export function saidNo(profile: unknown): boolean {
  return !!profile && typeof profile === 'object' && (profile as { shareInfo?: unknown }).shareInfo === 'no';
}
