import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { trackFunnelEvent } from "@/lib/funnelTracking";
import { useAuth } from "@/lib/AuthContext";
import { Capacitor } from "@capacitor/core";

const pendingEvents = new Set();
async function trackOnce(key, event) {
  if (pendingEvents.has(key)) return;
  try { if (localStorage.getItem(key)) return; } catch { return; }
  pendingEvents.add(key);
  try {
    if (await trackFunnelEvent(event)) localStorage.setItem(key, "1");
  } catch {} finally { pendingEvents.delete(key); }
}

function classifyPath(pathname) {
  if (pathname.startsWith("/mines/")) return { page_type: "mine_detail", resource_id: pathname.split("/")[2] || "" };
  if (pathname.startsWith("/listings/")) return { page_type: "listing_detail", resource_id: pathname.split("/")[2] || "" };
  if (pathname.startsWith("/admin/")) return { page_type: "admin", resource_id: "" };
  if (pathname === "/") return { page_type: "marketplace_home", resource_id: "" };
  return { page_type: "page", resource_id: "" };
}

export default function ActivityTracker() {
  const location = useLocation();
  const { user, authChecked } = useAuth();

  useEffect(() => {
    if (!authChecked) return;

    const track = async () => {
      try {
        const meta = classifyPath(location.pathname);
        await trackFunnelEvent({
          user, path: `${location.pathname}${location.search || ""}`,
          page_type: meta.page_type, resource_id: meta.resource_id,
        });
      } catch (error) {
        console.warn("Viewer activity tracking failed", error);
      }
    };

    track();
  }, [authChecked, location.pathname, location.search, user?.id, user?.email, user?.name, user?.role]);

  useEffect(() => {
    if (!authChecked) return;
    const platform = Capacitor.getPlatform();
    if (Capacitor.isNativePlatform()) {
      void trackOnce("ss_first_tracked_open_v1_" + platform, {
        user, path: "/", page_type: "app_acquisition",
        resource_id: "native_first_tracked_open", resource_name: platform,
      });
    }
    if (user?.id && user?.created_date) {
      const created = String(user.created_date);
      const timestamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/.test(created) ? created : created + "Z");
      if (Number.isFinite(timestamp) && Date.now() - timestamp >= 0 && Date.now() - timestamp < 86400000) {
        void trackOnce("ss_registration_v1_" + user.id, {
          user, path: "/register", page_type: "app_acquisition",
          resource_id: "account_registered", resource_name: platform,
        });
      }
    }
  }, [authChecked, user?.id, user?.created_date]);

  return null;
}
