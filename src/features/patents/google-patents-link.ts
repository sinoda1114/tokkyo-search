const GOOGLE_PATENTS_BASE_URL = "https://patents.google.com/patent/";

export function buildGooglePatentsUrl(publicationNumber: string): string {
  const trimmed = publicationNumber.trim();
  if (trimmed === "") {
    throw new Error("publicationNumber は必須です");
  }
  const normalized = trimmed.replace(/-/g, "");
  return `${GOOGLE_PATENTS_BASE_URL}${normalized}`;
}
