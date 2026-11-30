const PREVIEW_ORIGIN = 'https://preview.local.invalid';

/** Return only a same-origin, app-relative path for the founder's split panes. */
export function withDevSide(path, side) {
  const url = parseDevPreviewPath(path) ?? new URL('/', PREVIEW_ORIGIN);
  url.searchParams.set('bipDevSide', side === 'parent' ? 'parent' : 'teen');
  return `${url.pathname}${url.search}${url.hash}`;
}

function parseDevPreviewPath(path) {
  const input = typeof path === 'string' ? path.trim() : '';
  try {
    if (!input.startsWith('/') || input.startsWith('//') || input.includes('\\') || /[\u0000-\u001f\u007f]/u.test(input)) {
      throw new TypeError('Not an app-relative preview path');
    }
    const url = new URL(input, PREVIEW_ORIGIN);
    if (url.origin !== PREVIEW_ORIGIN || url.pathname.startsWith('//')) {
      throw new TypeError('Preview navigation must remain same-origin');
    }
    return url;
  } catch {
    // Invalid founder-provided preview routes are rejected, never navigated.
    return null;
  }
}
