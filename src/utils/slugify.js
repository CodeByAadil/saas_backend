/**
 * utils/slugify.js
 */
export default function slugify(text) {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g,     '-')   // spaces → hyphens
    .replace(/[^\w-]+/g, '')    // remove non-word chars
    .replace(/--+/g,     '-')   // collapse consecutive hyphens
    .replace(/^-+|-+$/g, '');   // trim leading/trailing hyphens
}