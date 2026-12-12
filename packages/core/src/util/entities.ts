/**
 * HTML entities decoded through parse5, the HTML parser the project already uses, so `&amp;`, `&#8211;` and named
 * references read as the characters a browser shows. The input is text that has had its tags removed (headlines,
 * titles, archive titles): a bare "<" in it is text, never a tag, so it is escaped before the fragment is parsed.
 */
import { parseFragment } from "parse5";

export function decodeEntities(text: string): string {
  if (!text || !text.includes("&")) return text;
  const fragment = parseFragment(text.replace(/</g, "&lt;"));
  let out = "";
  for (const node of fragment.childNodes) if ("value" in node && typeof node.value === "string") out += node.value;
  return out;
}
