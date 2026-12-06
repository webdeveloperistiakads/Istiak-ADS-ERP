"use client";

import * as React from "react";

/**
 * Old bookmarks and links (`/admin/iris/`, `/me/iris/`) land here and move to the new address
 * with the query string and hash kept (for example `?chat=…`). The site is a static export, so
 * the redirect has to happen in the browser; the web server also redirects (public/.htaccess).
 */
export function LegacyRedirect({ to }: { to: string }) {
  React.useEffect(() => {
    window.location.replace(`${to}${window.location.search}${window.location.hash}`);
  }, [to]);
  return (
    <p role="status" className="p-6 text-sm text-muted">
      Moving to the new address…
    </p>
  );
}
