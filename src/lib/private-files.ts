// Files kept in private storage (spec books hold Pronorm's list prices, so they are not public downloads).
//
// A private file is written as  storage://<bucket>/<path>  optionally followed by #page=<n>.
// It has no address of its own: opening it asks storage for a link that works for one hour, for the signed-in
// person only. Public files keep their ordinary https address.
import { supabase } from './supabase';

const PREFIX = 'storage://';

export function isPrivateFile(url: string | null | undefined): boolean {
  return !!url && url.startsWith(PREFIX);
}

function parse(url: string): { bucket: string; path: string; hash: string } | null {
  if (!isPrivateFile(url)) return null;
  const rest = url.slice(PREFIX.length);
  const cut = rest.indexOf('#');
  const body = cut >= 0 ? rest.slice(0, cut) : rest;
  const hash = cut >= 0 ? rest.slice(cut) : '';
  const slash = body.indexOf('/');
  if (slash <= 0 || slash === body.length - 1) return null;
  return { bucket: body.slice(0, slash), path: body.slice(slash + 1), hash };
}

/** A link to a private file that works for one hour. Throws with a plain message when it cannot be given. */
export async function signedLink(url: string): Promise<string> {
  const f = parse(url);
  if (!f) throw new Error('This file link is not valid.');
  const { data, error } = await supabase.storage.from(f.bucket).createSignedUrl(f.path, 3600);
  if (error || !data?.signedUrl) throw new Error('This file could not be opened. Sign in again and retry.');
  return data.signedUrl + f.hash;
}

/**
 * Opens a private file in a new tab. The tab is opened at once, while the tap still counts as the person's own
 * action (browsers block tabs opened later), and is pointed at the file when the link arrives.
 */
export async function openPrivateFile(url: string): Promise<void> {
  const tab = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  try {
    const link = await signedLink(url);
    if (tab) tab.location.href = link;
    else window.location.assign(link);
  } catch (e) {
    if (tab) tab.close();
    window.alert(e instanceof Error ? e.message : 'This file could not be opened.');
  }
}
