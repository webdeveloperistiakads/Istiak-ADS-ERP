import { LegacyRedirect } from "@/components/shell/legacy-redirect";

// Old address of Istiak AI. Kept so existing links and bookmarks still work.
export default function Page() {
  return <LegacyRedirect to="/admin/istiak-ai/" />;
}
