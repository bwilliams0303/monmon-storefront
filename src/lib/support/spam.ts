// A weak signal, never a block: a flagged message still reaches the staff inbox (marked), but the
// sender gets no confirmation email, so the form can't be used to deliver links to someone else.

/** Scheme or "www." links, plus bare domains on common TLDs (not the domain part of an email address). */
const URL_PATTERN =
  /(?:https?:\/\/|www\.)\S+|(?<![@\w.-])(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|info|biz|ru|cn|xyz|top|shop|site|online|link|click|live|store)\b(?:\/\S*)?/gi;

export function countUrls(text: string): number {
  return text.match(URL_PATTERN)?.length ?? 0;
}

export const MAX_URLS_IN_MESSAGE = 3;

export function looksLikeSpam(input: { name: string; subject: string; message: string }): boolean {
  return (
    countUrls(input.name) > 0 ||
    countUrls(input.subject) > 0 ||
    countUrls(input.message) > MAX_URLS_IN_MESSAGE
  );
}
