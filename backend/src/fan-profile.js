// Fan profile fields and their limits. Everything is optional; unknown keys
// are dropped. The avatar is a small image the browser already resized.
import { AuthError } from "./identity.js";

export const AVATAR_MAX = 96 * 1024; // data URL length
const GENRES = new Set(["concert", "campus", "festival", "jazz", "electronic", "classical"]);
const text = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

export function cleanFanProfile(p = {}) {
  if (typeof p !== "object" || p === null || Array.isArray(p)) throw new AuthError("bad_request", "profile must be an object");
  const out = {
    name: text(p.name, 24),
    bio: text(p.bio, 160),
    city: text(p.city, 16),
    email: text(p.email, 80),
    genres: Array.isArray(p.genres) ? [...new Set(p.genres.filter((g) => GENRES.has(g)))] : [],
    notify: p.notify === true,
    avatar: "",
  };
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new AuthError("bad_request", "email looks wrong");
  if (p.avatar) {
    if (typeof p.avatar !== "string" || p.avatar.length > AVATAR_MAX
      || !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(p.avatar)) {
      throw new AuthError("bad_request", "avatar must be a small webp, jpeg or png");
    }
    out.avatar = p.avatar;
  }
  return out;
}
