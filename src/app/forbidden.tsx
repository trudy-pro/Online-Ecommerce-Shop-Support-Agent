import { NoAccess } from "@/components/no-access";

/**
 * Rendered when a page calls forbidden() (non-admins on /admin/*). Normally
 * the proxy has already answered 403; this is the second, independent check.
 */
export default function Forbidden() {
  return <NoAccess />;
}
