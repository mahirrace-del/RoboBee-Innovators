"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  limit,
} from "firebase/firestore";
import {
  Bell,
  BellRing,
  CheckCheck,
  CheckSquare,
  Zap,
  Search,
  CheckCircle2,
  Pencil,
  Trash2,
  ExternalLink,
  X,
  Sparkles,
  Calendar,
  UserPlus,
  UserCog,
  ShieldCheck,
  Smartphone,
  Wallet,
  Receipt,
  AlertTriangle,
} from "lucide-react";
import styles from "./NotificationCenter.module.css";
import {
  PortalNotification,
  formatNotificationTime,
  markNotificationRead,
  markNotificationUnread,
  markAllNotificationsRead,
  deleteNotification,
  clearAllNotifications,
} from "@/lib/notifications";

/**
 * Gentle Web Audio chime synthesizer (zero external audio files needed)
 */
function playNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14); // A5

    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.38);
  } catch {
    // Silently ignore if blocked by browser autoplay policy
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function NotificationCenter() {
  const { user, userData, role } = useAuth();
  const router = useRouter();

  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [allNotifications, setAllNotifications] = useState<PortalNotification[]>([]);
  const [toasts, setToasts] = useState<PortalNotification[]>([]);
  const [pushStatus, setPushStatus] = useState<"idle" | "enabled" | "unsupported" | "denied" | "busy">("idle");
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);

  const initialLoadDoneRef = useRef(false);
  const seenToastIdsRef = useRef<Set<string>>(new Set());

  // Register Service Worker & detect existing Mobile/Browser Push subscription for Admins
  useEffect(() => {
    if (!user || role !== "admin" || typeof window === "undefined") return;
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setPushStatus("unsupported");
      return;
    }

    if (Notification.permission === "denied") {
      setPushStatus("denied");
    }

    navigator.serviceWorker
      .register("/sw.js")
      .then(async (reg) => {
        swRegRef.current = reg;
        if ("pushManager" in reg) {
          const existing = await reg.pushManager.getSubscription();
          if (existing && Notification.permission === "granted") {
            setPushStatus("enabled");
          }
        }
      })
      .catch(() => {});
  }, [user, role]);

  const handleEnableMobilePush = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user || role !== "admin" || typeof window === "undefined") return;
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setPushNotice("This browser does not support push notifications.");
      return;
    }

    setPushStatus("busy");
    setPushNotice(null);

    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setPushStatus("denied");
        setPushNotice("Permission denied. Allow notifications in browser settings.");
        return;
      }

      const reg = swRegRef.current || (await navigator.serviceWorker.register("/sw.js"));
      swRegRef.current = reg;

      if ("pushManager" in reg) {
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          const keyRes = await fetch("/api/push/public-key");
          const keyJson = await keyRes.json();
          if (!keyRes.ok || !keyJson?.publicKey) {
            throw new Error(keyJson?.error || "Could not load push key.");
          }
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey),
          });
        }

        const idToken = await user.getIdToken();
        const saveRes = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        });
        if (!saveRes.ok) {
          const errJson = await saveRes.json().catch(() => ({}));
          throw new Error(errJson?.error || "Failed to save mobile subscription.");
        }
      }

      setPushStatus("enabled");
      setPushNotice("Mobile alerts enabled for new recruitment applications!");
      reg.showNotification("RoboBee Alerts Active", {
        body: "You will now receive alerts on this device whenever someone applies.",
        icon: "/icon.png",
        badge: "/icon.png",
        tag: "robobee-test-ready",
      }).catch(() => {});
    } catch (err: any) {
      console.error("Enable mobile push error:", err);
      setPushStatus("idle");
      setPushNotice(err?.message || "Could not enable push alerts.");
    }
  };

  const addToast = (notif: PortalNotification) => {
    setToasts((prev) => {
      const filtered = prev.filter((t) => t.id !== notif.id);
      return [notif, ...filtered].slice(0, 3);
    });

    // Auto-dismiss after 9 seconds
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== notif.id));
    }, 9000);
  };

  const handleDismissToast = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const handleToastClick = async (notif: PortalNotification) => {
    setToasts((prev) => prev.filter((t) => t.id !== notif.id));
    if (!notif.read) {
      await markNotificationRead(notif.id);
    }
    if (notif.link) {
      router.push(notif.link);
    }
  };

  // Real-time listener for notifications
  useEffect(() => {
    if (!user) return;

    // Listen to notifications ordered by createdAt desc
    const q = query(
      collection(db, "notifications"),
      orderBy("createdAt", "desc"),
      limit(60)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const userEmail = (user.email || "").toLowerCase().trim();
        const portalEmail = String(userData?.email || "").toLowerCase().trim();
        const list: PortalNotification[] = [];

        snapshot.docs.forEach((d) => {
          const data = d.data();
          const target = String(data.recipientEmail || "").toLowerCase().trim();

          // Member sees: notifications targeted to their email (or UID) OR open "GENERAL" broadcasts
          const isTargetedToMe =
            (userEmail && target === userEmail) ||
            (portalEmail && target === portalEmail) ||
            (data.userId && data.userId === user.uid);
          const isGeneral = target === "general";
          const isAdminView =
            role === "admin" &&
            (data.type === "task_review" ||
              data.type === "recruitment_application" ||
              data.type === "profile_change_request" ||
              data.type === "payment_submitted" ||
              data.type === "expense_submitted");

          if (isTargetedToMe || isGeneral || isAdminView) {
            list.push({
              id: d.id,
              recipientEmail: data.recipientEmail || "",
              recipientName: data.recipientName || undefined,
              userId: data.userId || undefined,
              title: data.title || "Notification",
              message: data.message || "",
              type: data.type || "task_assigned",
              link: data.link || "/dashboard/tasks",
              read: !!data.read,
              createdAt: data.createdAt,
              senderEmail: data.senderEmail || undefined,
              senderName: data.senderName || undefined,
              metadata: data.metadata || {},
            });
          }
        });

        setAllNotifications(list);

        // POP-UP TOAST TRIGGER LOGIC:
        if (!initialLoadDoneRef.current) {
          initialLoadDoneRef.current = true;
          // On first page load, check if there's a fresh unread notification created in the last 20 mins
          const nowMs = Date.now();
          const freshUnread = list.find((n) => {
            if (n.read) return false;
            let ms = 0;
            if (n.createdAt?.toMillis) ms = n.createdAt.toMillis();
            else if (n.createdAt?.seconds) ms = n.createdAt.seconds * 1000;
            else if (typeof n.createdAt === "number") ms = n.createdAt;
            return ms > 0 && nowMs - ms < 20 * 60 * 1000;
          });
          if (freshUnread && !seenToastIdsRef.current.has(freshUnread.id)) {
            seenToastIdsRef.current.add(freshUnread.id);
            addToast(freshUnread);
          }
        } else {
          // Live additions while the member is actively using the website
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
              const d = change.doc;
              const data = d.data();
              const target = String(data.recipientEmail || "").toLowerCase().trim();
              const isTargetedToMe =
                (userEmail && target === userEmail) ||
                (portalEmail && target === portalEmail) ||
                (data.userId && data.userId === user.uid);
              const isGeneral = target === "general";
              const isAdminView =
                role === "admin" &&
                (data.type === "task_review" ||
                  data.type === "recruitment_application" ||
                  data.type === "profile_change_request");

              if ((isTargetedToMe || isGeneral || isAdminView) && !seenToastIdsRef.current.has(d.id)) {
                seenToastIdsRef.current.add(d.id);
                const notifItem: PortalNotification = {
                  id: d.id,
                  recipientEmail: data.recipientEmail || "",
                  recipientName: data.recipientName || undefined,
                  userId: data.userId || undefined,
                  title: data.title || "Notification",
                  message: data.message || "",
                  type: data.type || "task_assigned",
                  link: data.link || "/dashboard/tasks",
                  read: false,
                  createdAt: data.createdAt,
                  senderEmail: data.senderEmail || undefined,
                  senderName: data.senderName || undefined,
                  metadata: data.metadata || {},
                };
                addToast(notifItem);
                playNotificationChime();
                if (
                  role === "admin" &&
                  (data.type === "recruitment_application" ||
                    data.type === "profile_change_request") &&
                  typeof window !== "undefined" &&
                  "Notification" in window &&
                  Notification.permission === "granted" &&
                  swRegRef.current
                ) {
                  swRegRef.current
                    .showNotification(notifItem.title, {
                      body: notifItem.message,
                      icon: "/icon.png",
                      badge: "/icon.png",
                      tag: data.metadata?.applicantUid
                        ? `recruit-${data.metadata.applicantUid}`
                        : `robobee-${d.id}`,
                      data: { url: notifItem.link || "/dashboard/members?tab=recruitment" },
                    })
                    .catch(() => {});
                }
              }
            }
          });
        }
      },
      (error) => {
        console.error("Error subscribing to notifications:", error);
      }
    );

    return () => unsubscribe();
  }, [user, userData?.email, role]);

  // Close popover when clicking outside or pressing Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const unreadNotifications = useMemo(
    () => allNotifications.filter((n) => !n.read),
    [allNotifications]
  );

  const displayedNotifications = useMemo(() => {
    if (filter === "unread") {
      return unreadNotifications;
    }
    return allNotifications;
  }, [filter, allNotifications, unreadNotifications]);

  const unreadCount = unreadNotifications.length;

  const handleToggle = () => {
    setIsOpen((prev) => !prev);
  };

  const handleMarkAllRead = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const unreadIds = unreadNotifications.map((n) => n.id);
    if (unreadIds.length > 0) {
      await markAllNotificationsRead(unreadIds);
    }
  };

  const handleItemClick = async (notification: PortalNotification) => {
    if (!notification.read) {
      await markNotificationRead(notification.id);
    }
    setIsOpen(false);
    if (notification.link) {
      router.push(notification.link);
    }
  };

  const handleToggleRead = async (
    e: React.MouseEvent,
    notification: PortalNotification
  ) => {
    e.stopPropagation();
    if (notification.read) {
      await markNotificationUnread(notification.id);
    } else {
      await markNotificationRead(notification.id);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await deleteNotification(id);
  };

  const handleClearRead = async () => {
    const readIds = allNotifications.filter((n) => n.read).map((n) => n.id);
    if (readIds.length > 0) {
      await clearAllNotifications(readIds);
    }
  };

  const getIconForType = (type: string) => {
    switch (type) {
      case "task_assigned":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(132, 36, 58, 0.12)", color: "#84243a" }}
          >
            <CheckSquare size={17} />
          </div>
        );
      case "task_stage_change":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(156, 111, 24, 0.14)", color: "#9c6f18" }}
          >
            <Zap size={17} />
          </div>
        );
      case "task_review":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(6, 182, 212, 0.14)", color: "#0891b2" }}
          >
            <Search size={17} />
          </div>
        );
      case "task_completed":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(16, 185, 129, 0.14)", color: "#10b981" }}
          >
            <CheckCircle2 size={17} />
          </div>
        );
      case "task_updated":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(139, 92, 246, 0.14)", color: "#7c3aed" }}
          >
            <Pencil size={16} />
          </div>
        );
      case "schedule_alert":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(14, 165, 233, 0.14)", color: "#0284c7" }}
          >
            <Calendar size={17} />
          </div>
        );
      case "recruitment_application":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(217, 119, 6, 0.15)", color: "#b45309" }}
          >
            <UserPlus size={17} />
          </div>
        );
      case "profile_change_request":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(107, 15, 36, 0.12)", color: "#6B0F24" }}
          >
            <UserCog size={17} />
          </div>
        );
      case "profile_change_reviewed":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(16, 185, 129, 0.14)", color: "#15803d" }}
          >
            <ShieldCheck size={17} />
          </div>
        );
      case "payment_submitted":
      case "payment_verified":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(16, 185, 129, 0.14)", color: "#065f46" }}
          >
            <Wallet size={17} />
          </div>
        );
      case "payment_rejected":
      case "fee_reminder":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(217, 119, 6, 0.14)", color: "#b45309" }}
          >
            <AlertTriangle size={17} />
          </div>
        );
      case "expense_submitted":
      case "expense_approved":
      case "expense_rejected":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(132, 36, 58, 0.12)", color: "#84243a" }}
          >
            <Receipt size={17} />
          </div>
        );
      case "access_updated":
      case "membership_approved":
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(156, 111, 24, 0.14)", color: "#9c6f18" }}
          >
            <ShieldCheck size={17} />
          </div>
        );
      default:
        return (
          <div
            className={styles.iconBox}
            style={{ background: "rgba(156, 111, 24, 0.12)", color: "#9c6f18" }}
          >
            <Sparkles size={17} />
          </div>
        );
    }
  };

  const getCategoryLabel = (type: string) => {
    switch (type) {
      case "task_assigned":
        return "Task Assigned";
      case "task_stage_change":
        return "Sprint Update";
      case "task_review":
        return "Review Request";
      case "task_completed":
        return "Task Completed";
      case "task_updated":
        return "Task Updated";
      case "schedule_alert":
        return "Schedule Alert";
      case "recruitment_application":
        return "Recruitment";
      case "profile_change_request":
        return "Profile Change";
      case "profile_change_reviewed":
        return "Profile Update";
      case "payment_submitted":
        return "Payment Submitted";
      case "payment_verified":
        return "Payment Verified";
      case "payment_rejected":
        return "Payment Declined";
      case "fee_reminder":
        return "Fee Reminder";
      case "expense_submitted":
        return "Expense Claim";
      case "expense_approved":
        return "Claim Approved";
      case "expense_rejected":
        return "Claim Declined";
      case "access_updated":
        return "Access Update";
      case "membership_approved":
        return "Membership";
      default:
        return "Notification";
    }
  };

  const getToastIcon = (type: string) => {
    switch (type) {
      case "task_assigned":
        return <CheckSquare size={13} />;
      case "task_stage_change":
        return <Zap size={13} />;
      case "task_review":
        return <Search size={13} />;
      case "task_completed":
        return <CheckCircle2 size={13} />;
      case "schedule_alert":
        return <Calendar size={13} />;
      case "recruitment_application":
        return <UserPlus size={13} />;
      case "profile_change_request":
        return <UserCog size={13} />;
      case "profile_change_reviewed":
        return <ShieldCheck size={13} />;
      default:
        return <Bell size={13} />;
    }
  };

  if (!user) return null;

  return (
    <div className={styles.notificationWrapper}>
      <button
        onClick={handleToggle}
        className={`${styles.bellBtn} ${isOpen ? styles.bellBtnActive : ""}`}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={isOpen}
        title={unreadCount > 0 ? `${unreadCount} unread notification(s)` : "Notifications"}
      >
        {unreadCount > 0 ? <BellRing size={18} /> : <Bell size={18} />}
        {unreadCount > 0 && (
          <span className={styles.badge}>
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div className={styles.backdrop} onClick={() => setIsOpen(false)} />

          <div
            ref={popoverRef}
            className={styles.popover}
            role="dialog"
            aria-label="Member Notifications"
          >
            {/* Header */}
            <div className={styles.popoverHeader}>
              <div className={styles.headerTop}>
                <div className={styles.headerTitleGroup}>
                  <h3 className={styles.headerTitle}>Notifications</h3>
                  {unreadCount > 0 && (
                    <span className={styles.unreadTag}>
                      {unreadCount} new
                    </span>
                  )}
                </div>

                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllRead}
                    className={styles.markAllBtn}
                    title="Mark all notifications as read"
                  >
                    <CheckCheck size={14} />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>

              <div className={styles.filterTabs}>
                <button
                  onClick={() => setFilter("all")}
                  className={`${styles.tabBtn} ${
                    filter === "all" ? styles.tabBtnActive : ""
                  }`}
                >
                  All ({allNotifications.length})
                </button>
                <button
                  onClick={() => setFilter("unread")}
                  className={`${styles.tabBtn} ${
                    filter === "unread" ? styles.tabBtnActive : ""
                  }`}
                >
                  Unread ({unreadCount})
                </button>
              </div>

              {role === "admin" && pushStatus !== "unsupported" && (
                <div style={{ marginTop: "0.6rem", display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                  <button
                    type="button"
                    onClick={handleEnableMobilePush}
                    disabled={pushStatus === "busy"}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "0.4rem",
                      width: "100%",
                      padding: "0.42rem 0.75rem",
                      borderRadius: "8px",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      cursor: pushStatus === "busy" ? "wait" : "pointer",
                      background: pushStatus === "enabled" ? "#eaf4ec" : "#fbf0f2",
                      color: pushStatus === "enabled" ? "#166534" : "#84243a",
                      border: `1px solid ${pushStatus === "enabled" ? "#bbf7d0" : "#ead0d5"}`,
                    }}
                  >
                    <Smartphone size={14} />
                    <span>
                      {pushStatus === "enabled"
                        ? "Mobile Push Alerts On ✓ (Tap to Refresh)"
                        : pushStatus === "busy"
                        ? "Enabling Mobile Alerts…"
                        : pushStatus === "denied"
                        ? "Notifications Blocked in Browser"
                        : "Enable Mobile Push Alerts"}
                    </span>
                  </button>
                  {pushNotice && (
                    <span style={{ fontSize: "0.7rem", color: "#52525b", textAlign: "center" }}>
                      {pushNotice}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* List */}
            <div className={styles.listContainer}>
              {displayedNotifications.length === 0 ? (
                <div className={styles.emptyState}>
                  <div className={styles.emptyIcon}>
                    <Bell size={24} />
                  </div>
                  <div className={styles.emptyTitle}>
                    {filter === "unread"
                      ? "No unread notifications"
                      : "No notifications yet"}
                  </div>
                  <p className={styles.emptySubtitle}>
                    {filter === "unread"
                      ? "You are all caught up with your tasks and sprint updates."
                      : "When you receive a new task or update, it will appear here."}
                  </p>
                </div>
              ) : (
                displayedNotifications.map((item) => (
                  <div
                    key={item.id}
                    className={`${styles.notificationItem} ${
                      !item.read ? styles.notificationUnread : ""
                    }`}
                    onClick={() => handleItemClick(item)}
                  >
                    {getIconForType(item.type)}

                    <div className={styles.contentBox}>
                      <div className={styles.itemHeader}>
                        <div className={styles.itemTitle}>{item.title}</div>
                        <span className={styles.itemTime}>
                          {formatNotificationTime(item.createdAt)}
                        </span>
                      </div>

                      <p className={styles.itemMessage}>{item.message}</p>

                      <div className={styles.actionsRow}>
                        <button
                          onClick={(e) => handleToggleRead(e, item)}
                          className={styles.itemActionBtn}
                          title={item.read ? "Mark as unread" : "Mark as read"}
                        >
                          <CheckCheck size={12} />
                          {item.read ? "Mark unread" : "Mark read"}
                        </button>

                        <button
                          onClick={(e) => handleDelete(e, item.id)}
                          className={`${styles.itemActionBtn} ${styles.itemActionBtnDanger}`}
                          title="Delete notification"
                        >
                          <Trash2 size={12} />
                          Dismiss
                        </button>
                      </div>
                    </div>

                    {!item.read && <span className={styles.unreadDot} />}
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className={styles.popoverFooter}>
              <button
                onClick={() => {
                  setIsOpen(false);
                  const latest = displayedNotifications[0];
                  router.push(latest?.link || (role === "admin" ? "/dashboard/members?tab=inbox" : "/dashboard/finance"));
                }}
                className={styles.footerLink}
                style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
              >
                {displayedNotifications[0]?.type?.startsWith("payment") ||
                displayedNotifications[0]?.type?.startsWith("expense") ||
                displayedNotifications[0]?.type === "fee_reminder"
                  ? role === "admin"
                    ? "Treasury & Ledger →"
                    : "My Fees & Claims →"
                  : displayedNotifications[0]?.type === "recruitment_application" ||
                    displayedNotifications[0]?.type === "profile_change_request" ||
                    displayedNotifications[0]?.type === "access_updated"
                  ? role === "admin"
                    ? "Members & Access →"
                    : "Classes →"
                  : "Sprint Board →"}
              </button>

              {allNotifications.some((n) => n.read) && (
                <button onClick={handleClearRead} className={styles.clearReadBtn}>
                  Clear read
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* Real-Time Floating Pop-Up Toasts */}
      {toasts.length > 0 && (
        <div className={styles.toastContainer} aria-live="polite">
          {toasts.map((toast) => {
            const categoryLabel = getCategoryLabel(toast.type);
            return (
              <div
                key={toast.id}
                className={styles.toastItem}
                onClick={() => handleToastClick(toast)}
                role="alert"
              >
                <div className={styles.toastTop}>
                  <div className={styles.toastCategoryPill}>
                    {getToastIcon(toast.type)}
                    <span>{categoryLabel}</span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDismissToast(e, toast.id)}
                    className={styles.toastDismissBtn}
                    aria-label="Dismiss notification"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className={styles.toastTitle}>{toast.title}</div>
                <div className={styles.toastMessage}>{toast.message}</div>

                <div className={styles.toastActions}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToastClick(toast);
                    }}
                    className={styles.toastViewBtn}
                  >
                    <span>
                      {toast.type === "recruitment_application"
                        ? "Review Application"
                        : toast.type === "profile_change_request"
                        ? "Review Profile"
                        : toast.type === "payment_submitted" || toast.type === "expense_submitted"
                        ? "Review in Treasury"
                        : toast.type === "payment_verified" || toast.type === "payment_rejected" || toast.type === "fee_reminder" || toast.type === "expense_approved" || toast.type === "expense_rejected"
                        ? "Open My Fees"
                        : toast.type === "access_updated"
                        ? "Open Classes"
                        : toast.type === "schedule_alert"
                        ? "View Schedule"
                        : "Open Update"}
                    </span>
                    <ExternalLink size={12} />
                  </button>
                  <span className={styles.toastTime}>
                    {formatNotificationTime(toast.createdAt)}
                  </span>
                </div>

                <div className={styles.toastProgressBar} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
