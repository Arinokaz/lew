export function isOxfordAudio(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.origin === "https://www.oxfordlearnersdictionaries.com" &&
      !url.username && !url.password && !url.search && !url.hash &&
      url.pathname.startsWith("/media/english/") && /\.(mp3|ogg)$/.test(url.pathname);
  } catch {
    return false;
  }
}
