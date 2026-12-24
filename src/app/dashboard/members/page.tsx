"use client";

import { useAuth } from "@/context/AuthContext";
import { createMemberAuthAccount, db } from "@/lib/firebase";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import styles from "./members.module.css";
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  UserCog,
  UserPlus,
  Users,
} from "lucide-react";
import {
  PERMISSION_LIST,
  ROLE_PRESETS,
  getUserRoleBadge,
} from "@/lib/permissions";
import { CURRICULUM_COURSES, CourseTrackId } from "@/lib/curriculumData";
import { ALL_COURSE_TRACK_IDS } from "@/lib/curriculumAccess";
import { CLASS_LEVEL_OPTIONS, GENDER_OPTIONS } from "@/lib/memberOptions";
import {
  buildMemberWelcomeMessage,
  buildWhatsAppDeepLink,
  DEFAULT_CLASS_SCHEDULE,
  DEFAULT_PORTAL_URL,
  generateTemporaryPassword,
  WELCOME_SCHEDULE_STORAGE_KEY,
} from "@/lib/welcomeMessage";
import {
  computeProfileDiffs,
  ProfileChangeRequestDoc,
} from "@/lib/profileChangeTypes";

interface MergedRecruitmentApp {
  key: string;
  recruitmentId?: string;
  userId?: string;
  name: string;
  email: string;
  phone: string;
  gender?: string;
  classLevel?: string;
  institution?: string;
  department?: string;
  skills?: string;
  reason?: string;
  status: "pending" | "approved" | "rejected";
  submittedAt?: string;
  welcomeWhatsAppSentAt?: string;
}

interface WelcomeBannerState {
  type: "success" | "warning" | "error";
  summary: string;
  detail?: string;
  fallbackWaMeUrl?: string;
  messageText?: string;
  copied?: boolean;
}

export default function MembersDashboard() {
  const { role, canManage, user: currentUser } = useAuth();
  const canAccess = role === "admin" || canManage("manage_members");

  const [activeTab, setActiveTab] = useState<"members" | "recruitment" | "profile_requests">("members");
  const [users, setUsers] = useState<any[]>([]);
  const [recruitmentApps, setRecruitmentApps] = useState<any[]>([]);
  const [recruitmentFilter, setRecruitmentFilter] = useState<string>("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [appCoursesMap, setAppCoursesMap] = useState<Record<string, CourseTrackId[]>>({});

  // Member Profile Change Requests State
  const [profileRequests, setProfileRequests] = useState<ProfileChangeRequestDoc[]>([]);
  const [profileReqFilter, setProfileReqFilter] = useState<string>("pending");
  const [profileAdminNotes, setProfileAdminNotes] = useState<Record<string, string>>({});
  const [reviewingProfileId, setReviewingProfileId] = useState<string | null>(null);
  const [profileReviewBanner, setProfileReviewBanner] = useState<{
    type: "success" | "warning" | "error";
    summary: string;
    detail?: string;
  } | null>(null);

  // Role & Course Access Modal State
  const [editingMember, setEditingMember] = useState<any | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string>("member");
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [selectedCourses, setSelectedCourses] = useState<CourseTrackId[]>([]);
  const [selectedUnlockAllClasses, setSelectedUnlockAllClasses] = useState<boolean>(false);
  const [selectedMemberClassIds, setSelectedMemberClassIds] = useState<string[]>([]);
  const [showIndividualClassesPicker, setShowIndividualClassesPicker] = useState<boolean>(false);
  const [customRoleTitle, setCustomRoleTitle] = useState<string>("");
  const [selectedStatus, setSelectedStatus] = useState<string>("member");
  const [isSavingRole, setIsSavingRole] = useState(false);

  // Direct Admin Member Provisioning Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
    gender: "Male",
    classLevel: "Class 5",
    institution: "",
    role: "member" as "member" | "admin",
    allowedCourses: ["junior_explorers"] as CourseTrackId[],
    unlockAllClasses: false,
  });
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createdCredentials, setCreatedCredentials] = useState<{
    memberCode: string;
    name: string;
    email: string;
    password: string;
    phone: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Ready-Made Manual Welcome Message State
  const [nextClassSchedule, setNextClassSchedule] = useState(DEFAULT_CLASS_SCHEDULE);
  const [showWelcomePreview, setShowWelcomePreview] = useState(false);
  const [approvingAppKey, setApprovingAppKey] = useState<string | null>(null);
  const [welcomeBanner, setWelcomeBanner] = useState<WelcomeBannerState | null>(null);
  const [copiedCreateWelcome, setCopiedCreateWelcome] = useState(false);

  // Admin Reset Member Password & Temporary Access Modal State
  const [resetModalMember, setResetModalMember] = useState<{
    id: string;
    name?: string;
    email?: string;
    phone?: string;
    memberCode?: string;
  } | null>(null);
  const [resetTempPassword, setResetTempPassword] = useState("");
  const [resetBusy, setResetBusy] = useState<"temp_password" | "reset_email" | null>(null);
  const [resetError, setResetError] = useState("");
  const [resetNeedsServiceAccount, setResetNeedsServiceAccount] = useState(false);
  const [resetResult, setResetResult] = useState<{
    mode: "temp_password" | "reset_email";
    memberName: string;
    memberCode: string;
    loginEmail: string;
    phone: string;
    tempPassword?: string;
    instructionMessage: string;
    waMeUrl: string;
  } | null>(null);
  const [copiedResetMsg, setCopiedResetMsg] = useState(false);
  const [copiedResetPw, setCopiedResetPw] = useState(false);

  // Sync tab from URL query & restore saved next class schedule
  useEffect(() => {
    if (typeof window !== "undefined") {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab === "recruitment") {
        setActiveTab("recruitment");
      } else if (tab === "profile_requests") {
        setActiveTab("profile_requests");
      }
      const savedSchedule = window.localStorage.getItem(WELCOME_SCHEDULE_STORAGE_KEY);
      if (savedSchedule && savedSchedule.trim()) {
        setNextClassSchedule(savedSchedule);
      }
    }
  }, []);

  const handleClassScheduleChange = (val: string) => {
    setNextClassSchedule(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(WELCOME_SCHEDULE_STORAGE_KEY, val);
    }
  };

  useEffect(() => {
    if (!canAccess) return;

    const unsubUsers = onSnapshot(
      collection(db, "users"),
      (snapshot) => {
        if (!snapshot.empty) {
          const allUsers: any[] = snapshot.docs.map((d) => ({
            id: d.id,
            ...(d.data() as any),
          }));
          if (
            !allUsers.some(
              (u) =>
                (u.email || "").toLowerCase() === "mahir.race@gmail.com" ||
                u.id === "C2OOIbUqumPNFx6GS42eD40380V2"
            )
          ) {
            allUsers.unshift({
              id: currentUser?.uid || "C2OOIbUqumPNFx6GS42eD40380V2",
              name: "Mostakim Rahman Mahir",
              email: currentUser?.email || "mahir.race@gmail.com",
              role: "admin",
              roleTitle: "Team Leader & Founder",
              allowedCourses: ALL_COURSE_TRACK_IDS,
            });
          }
          setUsers(allUsers);
        } else {
          setUsers([
            {
              id: currentUser?.uid || "C2OOIbUqumPNFx6GS42eD40380V2",
              name: "Mostakim Rahman Mahir",
              email: currentUser?.email || "mahir.race@gmail.com",
              role: "admin",
              roleTitle: "Team Leader & Founder",
              allowedCourses: ALL_COURSE_TRACK_IDS,
            },
          ]);
        }
      },
      (err) => {
        console.warn("Could not read users from Firestore:", err);
      }
    );

    const unsubRecruit = onSnapshot(collection(db, "recruitment"), (snapshot) => {
      const apps = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      setRecruitmentApps(apps);
    });

    let unsubProfileReqs: (() => void) | undefined;
    if (role === "admin") {
      unsubProfileReqs = onSnapshot(
        collection(db, "profile_change_requests"),
        (snapshot) => {
          const list = snapshot.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) } as ProfileChangeRequestDoc))
            .sort((a, b) => {
              const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
              const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
              return tb - ta;
            });
          setProfileRequests(list);
        },
        () => {}
      );
    }

    return () => {
      unsubUsers();
      unsubRecruit();
      if (unsubProfileReqs) unsubProfileReqs();
    };
  }, [canAccess, role, currentUser?.email, currentUser?.uid]);

  const fetchProfileRequestsViaApi = useCallback(async () => {
    if (!canAccess || !currentUser) return;
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch("/api/profile-change-requests?scope=all", {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.requests)) {
          setProfileRequests(data.requests);
        }
      }
    } catch (err) {
      console.warn("Failed to load profile change requests:", err);
    }
  }, [canAccess, currentUser]);

  useEffect(() => {
    if (canAccess && role !== "admin") {
      fetchProfileRequestsViaApi();
    }
  }, [canAccess, role, fetchProfileRequestsViaApi]);

  // Separate strictly active members vs pending/declined recruitment applicants!
  const activeMembers = useMemo(
    () => users.filter((u) => u.role === "member" || u.role === "admin"),
    [users]
  );

  const mergedRecruitmentApps = useMemo<MergedRecruitmentApp[]>(() => {
    const byUid = new Map<string, any>();
    const byEmail = new Map<string, any>();
    users.forEach((u) => {
      byUid.set(u.id, u);
      if (u.email) byEmail.set(String(u.email).toLowerCase().trim(), u);
    });

    const seenUserIds = new Set<string>();
    const seenEmails = new Set<string>();
    const list: MergedRecruitmentApp[] = [];

    recruitmentApps.forEach((r) => {
      const email = String(r.email || "").toLowerCase().trim();
      const matchedUser =
        (r.uid && byUid.get(r.uid)) || (email && byEmail.get(email)) || null;
      const userId = matchedUser?.id || r.uid;
      if (userId) seenUserIds.add(userId);
      if (email) seenEmails.add(email);

      const userRole = matchedUser?.role;
      const derivedStatus: "pending" | "approved" | "rejected" =
        userRole === "member" || userRole === "admin"
          ? "approved"
          : userRole === "declined"
          ? "rejected"
          : r.status === "approved" || r.status === "rejected"
          ? r.status
          : "pending";

      list.push({
        key: `rec_${r.id}`,
        recruitmentId: r.id,
        userId,
        name: r.name || matchedUser?.name || "Applicant",
        email: r.email || matchedUser?.email || "",
        phone: r.phone || matchedUser?.phone || "",
        gender: r.gender || matchedUser?.gender,
        classLevel: r.classLevel || matchedUser?.classLevel,
        institution: r.institution || matchedUser?.institution,
        department: r.department || matchedUser?.department,
        skills: r.skills,
        reason: r.reason,
        status: derivedStatus,
        submittedAt: r.submittedAt || matchedUser?.joinedAt || matchedUser?.createdAt,
        welcomeWhatsAppSentAt:
          r.welcomeWhatsAppSentAt || matchedUser?.welcomeWhatsAppSentAt,
      });
    });

    // Include any pending or declined accounts created via /recruitment before paired recruitment doc existed (e.g. Joyanta Saha)
    users.forEach((u) => {
      const email = String(u.email || "").toLowerCase().trim();
      if (u.role !== "pending" && u.role !== "declined") return;
      if (seenUserIds.has(u.id) || (email && seenEmails.has(email))) return;

      list.push({
        key: `usr_${u.id}`,
        userId: u.id,
        name: u.name || "Applicant",
        email: u.email || "",
        phone: u.phone || "",
        gender: u.gender,
        classLevel: u.classLevel,
        institution: u.institution,
        department: u.department,
        skills: u.skills,
        reason: u.reason,
        status: u.role === "declined" ? "rejected" : "pending",
        submittedAt: u.joinedAt || u.createdAt,
        welcomeWhatsAppSentAt: u.welcomeWhatsAppSentAt,
      });
    });

    list.sort((a, b) => {
      const ta = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
      const tb = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
      return tb - ta;
    });
    return list;
  }, [users, recruitmentApps]);

  const handleOpenRoleModal = (member: any) => {
    setEditingMember(member);
    setSelectedStatus(member.role || "member");
    setSelectedPermissions(Array.isArray(member.permissions) ? member.permissions : []);
    setSelectedCourses(Array.isArray(member.allowedCourses) ? member.allowedCourses : []);
    setSelectedUnlockAllClasses(Boolean(member.unlockAllClasses));
    setSelectedMemberClassIds(
      Array.isArray(member.unlockedClassIds)
        ? member.unlockedClassIds.filter((x: unknown): x is string => typeof x === "string")
        : []
    );
    setShowIndividualClassesPicker(false);
    setCustomRoleTitle(member.roleTitle || "");

    if (member.role === "admin") {
      setSelectedPreset("admin");
    } else if (member.rolePreset) {
      setSelectedPreset(member.rolePreset);
    } else {
      const matched = ROLE_PRESETS.find(
        (p) =>
          p.id !== "admin" &&
          p.permissions.length === (member.permissions?.length || 0) &&
          p.permissions.every((perm: string) => member.permissions?.includes(perm))
      );
      setSelectedPreset(
        matched ? matched.id : member.permissions?.length ? "custom" : "member"
      );
    }
  };

  const handlePresetChange = (presetId: string) => {
    setSelectedPreset(presetId);
    if (presetId === "admin") {
      setSelectedStatus("admin");
      const adminPreset = ROLE_PRESETS.find((p) => p.id === "admin");
      setSelectedPermissions(adminPreset ? [...adminPreset.permissions] : []);
      setCustomRoleTitle("Administrator");
    } else if (presetId === "member") {
      setSelectedStatus("member");
      setSelectedPermissions([]);
      setCustomRoleTitle("");
    } else if (presetId === "custom") {
      setSelectedStatus("member");
    } else {
      setSelectedStatus("member");
      const preset = ROLE_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        setSelectedPermissions([...preset.permissions]);
        setCustomRoleTitle(preset.name);
      }
    }
  };

  const handleTogglePermission = (permKey: string) => {
    setSelectedPreset("custom");
    setSelectedPermissions((prev) =>
      prev.includes(permKey) ? prev.filter((k) => k !== permKey) : [...prev, permKey]
    );
  };

  const handleToggleCourse = (courseId: CourseTrackId) => {
    setSelectedCourses((prev) =>
      prev.includes(courseId) ? prev.filter((c) => c !== courseId) : [...prev, courseId]
    );
  };

  const handleSelectAllCourses = () => {
    setSelectedCourses([...ALL_COURSE_TRACK_IDS]);
  };

  const handleClearAllCourses = () => {
    setSelectedCourses([]);
  };

  const handleToggleMemberClass = (classId: string) => {
    setSelectedMemberClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]
    );
  };

  const handleSetCourseMemberClasses = (courseId: CourseTrackId, select: boolean) => {
    const course = CURRICULUM_COURSES.find((c) => c.id === courseId);
    if (!course) return;
    const liveIds = course.months
      .flatMap((m) => m.classes)
      .filter((c) => c.status === "live")
      .map((c) => c.id);
    if (liveIds.length === 0) return;
    const liveIdSet = new Set(liveIds);
    setSelectedMemberClassIds((prev) =>
      select
        ? Array.from(new Set([...prev, ...liveIds]))
        : prev.filter((id) => !liveIdSet.has(id))
    );
  };

  const handleSaveRole = async () => {
    if (!editingMember) return;
    setIsSavingRole(true);

    try {
      const isSelf = editingMember.id === currentUser?.uid;
      const finalRole =
        isSelf && role === "admin"
          ? "admin"
          : selectedPreset === "admin"
          ? "admin"
          : selectedStatus;
      const safePreset =
        finalRole === "admin"
          ? "admin"
          : selectedPreset === "admin"
          ? "member"
          : selectedPreset;
      const finalPermissions =
        finalRole !== "admin" && safePreset === "member" ? [] : selectedPermissions;
      const finalTitle =
        finalRole !== "admin" && safePreset === "member" ? "" : customRoleTitle.trim();

      await updateDoc(doc(db, "users", editingMember.id), {
        role: finalRole,
        permissions: finalPermissions,
        allowedCourses: selectedCourses,
        unlockAllClasses: finalRole === "admin" ? true : selectedUnlockAllClasses,
        unlockedClassIds: Array.from(new Set(selectedMemberClassIds)),
        rolePreset: safePreset,
        roleTitle: finalTitle,
      });

      alert(
        `Updated roles & course access for ${editingMember.name || editingMember.email}!`
      );
      setEditingMember(null);
    } catch (error) {
      console.error("Error saving roles:", error);
      alert("Failed to update member role. Please check permissions.");
    } finally {
      setIsSavingRole(false);
    }
  };

  const handleDirectStatusChange = async (userId: string, newStatus: string) => {
    if (userId === currentUser?.uid && role === "admin" && newStatus !== "admin") {
      alert("You cannot demote yourself to prevent locking out the admin account!");
      return;
    }

    try {
      await updateDoc(doc(db, "users", userId), {
        role: newStatus,
        ...(newStatus === "admin"
          ? {
              rolePreset: "admin",
              roleTitle: "Administrator",
            }
          : {
              rolePreset: "member",
              permissions: [],
              roleTitle: "",
            }),
      });
    } catch (error) {
      console.error("Error updating status:", error);
      alert("Failed to update status.");
    }
  };

  const handleDeleteUser = async (userId: string, userEmail: string) => {
    if (userId === currentUser?.uid) {
      alert("You cannot delete your own account from here.");
      return;
    }
    if (
      window.confirm(
        `Are you sure you want to remove user "${userEmail}" from the database? This cannot be undone.`
      )
    ) {
      try {
        await deleteDoc(doc(db, "users", userId));
        await deleteDoc(doc(db, "recruitment", userId)).catch(() => {});
      } catch (error) {
        console.error("Error deleting user:", error);
        alert("Failed to delete user.");
      }
    }
  };

  const getAppCourses = (appKey: string): CourseTrackId[] =>
    appCoursesMap[appKey] ?? ["junior_explorers"];

  const toggleAppCourse = (appKey: string, courseId: CourseTrackId) => {
    const current = getAppCourses(appKey);
    const next = current.includes(courseId)
      ? current.filter((c) => c !== courseId)
      : [...current, courseId];
    setAppCoursesMap((prev) => ({ ...prev, [appKey]: next }));
  };

  const showReadyMadeWelcomeMessage = (
    app: MergedRecruitmentApp,
    fromApproval: boolean = false
  ) => {
    const portalUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/portal`
        : DEFAULT_PORTAL_URL;
    const messageText = buildMemberWelcomeMessage({
      name: app.name,
      email: app.email,
      classSchedule: nextClassSchedule.trim() || DEFAULT_CLASS_SCHEDULE,
      portalUrl,
    });
    const fallbackWaMeUrl = app.phone
      ? buildWhatsAppDeepLink(app.phone, messageText)
      : "";

    setWelcomeBanner({
      type: "success",
      summary: fromApproval
        ? `Approved ${app.name} as a Member ✓ — Ready-Made Welcome Message`
        : `Ready-Made Welcome Message for ${app.name}`,
      detail:
        "Copy the welcome message below and send it manually using your own WhatsApp account.",
      fallbackWaMeUrl: fallbackWaMeUrl || undefined,
      messageText,
      copied: false,
    });
  };

  const handleUpdateAppStatus = async (
    app: MergedRecruitmentApp,
    newStatus: "approved" | "rejected"
  ) => {
    if (approvingAppKey === app.key) return;
    setApprovingAppKey(app.key);

    try {
      const grantedCourses = getAppCourses(app.key);
      if (app.recruitmentId) {
        await updateDoc(doc(db, "recruitment", app.recruitmentId), {
          status: newStatus,
        });
      }
      if (app.userId) {
        await setDoc(
          doc(db, "users", app.userId),
          {
            role: newStatus === "approved" ? "member" : "declined",
            ...(newStatus === "approved"
              ? {
                  rolePreset: "member",
                  permissions: [],
                  roleTitle: "",
                  allowedCourses: grantedCourses,
                  approvedAt: new Date().toISOString(),
                }
              : {}),
          },
          { merge: true }
        );
      }

      if (newStatus === "approved") {
        showReadyMadeWelcomeMessage(app, true);
      } else {
        setWelcomeBanner({
          type: "warning",
          summary: `Declined application from ${app.name}.`,
        });
      }
    } catch (error) {
      console.error("Error updating status:", error);
      alert("Failed to update recruitment application status.");
    } finally {
      setApprovingAppKey(null);
    }
  };

  const handleDeleteApp = async (app: MergedRecruitmentApp) => {
    if (
      window.confirm(
        `Are you sure you want to permanently delete application from ${app.name}?`
      )
    ) {
      try {
        if (app.recruitmentId) {
          await deleteDoc(doc(db, "recruitment", app.recruitmentId));
        }
        if (app.userId && app.status !== "approved") {
          await deleteDoc(doc(db, "users", app.userId));
        }
      } catch (error) {
        console.error("Error deleting application:", error);
        alert("Failed to delete application.");
      }
    }
  };

  const handleGeneratePassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    let pw = "RB-";
    for (let i = 0; i < 6; i++) {
      pw += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setCreateForm((prev) => ({ ...prev, password: pw }));
  };

  const handleCreateMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateBusy(true);
    setCreateError("");
    setCreatedCredentials(null);
    setCopiedCreateWelcome(false);

    const cleanName = createForm.name.trim();
    const cleanEmail = createForm.email.trim().toLowerCase();
    const cleanPhone = createForm.phone.trim();
    const cleanInstitution = createForm.institution.trim();
    const nowIso = new Date().toISOString();
    const memberCode = `RB-${Math.floor(1000 + Math.random() * 9000)}`;

    try {
      const newUid = await createMemberAuthAccount(cleanEmail, createForm.password);
      await setDoc(doc(db, "users", newUid), {
        memberCode,
        name: cleanName,
        email: cleanEmail,
        authEmail: cleanEmail,
        phone: cleanPhone,
        gender: createForm.gender,
        classLevel: createForm.classLevel,
        institution: cleanInstitution,
        department: cleanInstitution
          ? `${createForm.classLevel} • ${cleanInstitution}`
          : createForm.classLevel,
        username: cleanEmail.split("@")[0],
        role: createForm.role,
        rolePreset: createForm.role === "admin" ? "admin" : "member",
        permissions: [],
        roleTitle: createForm.role === "admin" ? "Administrator" : "",
        allowedCourses:
          createForm.role === "admin"
            ? ALL_COURSE_TRACK_IDS
            : createForm.allowedCourses,
        unlockAllClasses:
          createForm.role === "admin" ? true : createForm.unlockAllClasses,
        unlockedClassIds: [],
        createdByAdmin: true,
        joinedAt: nowIso,
        createdAt: nowIso,
      });

      const creds = {
        memberCode,
        name: cleanName,
        email: cleanEmail,
        password: createForm.password,
        phone: cleanPhone,
      };
      setCreatedCredentials(creds);
      setCopiedCreds(false);
    } catch (err: any) {
      console.error("Admin direct member creation failed:", err);
      const code = err?.code;
      if (code === "auth/email-already-in-use") {
        setCreateError("A Firebase login with this email already exists.");
      } else {
        setCreateError(err?.message || "Failed to create member profile.");
      }
    } finally {
      setCreateBusy(false);
    }
  };

  const handleCopyCredentials = () => {
    if (!createdCredentials) return;
    const text = `RoboBee Innovators Member Portal Login\nMember ID: ${createdCredentials.memberCode}\nName: ${createdCredentials.name}\nEmail: ${createdCredentials.email}\nPassword: ${createdCredentials.password}\nPortal: https://www.robobeeinnovators.org/portal`;
    navigator.clipboard?.writeText(text).then(() => setCopiedCreds(true));
  };

  const handleOpenResetModal = (member: {
    id: string;
    name?: string;
    email?: string;
    phone?: string;
    memberCode?: string;
  }) => {
    setResetModalMember(member);
    setResetTempPassword(generateTemporaryPassword());
    setResetError("");
    setResetNeedsServiceAccount(false);
    setResetResult(null);
    setCopiedResetMsg(false);
    setCopiedResetPw(false);
  };

  const handleCloseResetModal = () => {
    if (resetBusy) return;
    setResetModalMember(null);
    setResetError("");
    setResetNeedsServiceAccount(false);
    setResetResult(null);
  };

  const handleExecutePasswordReset = async (mode: "temp_password" | "reset_email") => {
    if (!currentUser || !resetModalMember) return;
    const trimmedTemp = resetTempPassword.trim();
    if (mode === "temp_password" && trimmedTemp.length < 6) {
      setResetError("Temporary password must be at least 6 characters long.");
      return;
    }

    setResetBusy(mode);
    setResetError("");
    setResetNeedsServiceAccount(false);
    try {
      const idToken = await currentUser.getIdToken();
      const portalUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}/portal`
          : DEFAULT_PORTAL_URL;
      const res = await fetch("/api/admin/reset-member-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          targetUid: resetModalMember.id,
          mode,
          tempPassword: mode === "temp_password" ? trimmedTemp : undefined,
          portalUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        if (data?.errorCode === "NO_SERVICE_ACCOUNT") {
          setResetNeedsServiceAccount(true);
        }
        setResetError(data?.error || "Failed to reset member password.");
        return;
      }

      setResetResult({
        mode: data.mode,
        memberName: data.memberName,
        memberCode: data.memberCode,
        loginEmail: data.loginEmail,
        phone: data.phone || "",
        tempPassword: data.tempPassword,
        instructionMessage: data.instructionMessage,
        waMeUrl: data.waMeUrl || "",
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to reset member password.";
      setResetError(msg);
    } finally {
      setResetBusy(null);
    }
  };

  if (!canAccess) {
    return (
      <div style={{ color: "#ff5555", padding: "2rem" }}>
        Access Denied. Member Management or Admin privileges required.
      </div>
    );
  }

  const filteredUsers = activeMembers.filter((u) => {
    const q = searchQuery.toLowerCase();
    const name = (u.name || "").toLowerCase();
    const email = (u.email || "").toLowerCase();
    const username = (u.username || "").toLowerCase();
    const memberCode = (u.memberCode || "").toLowerCase();
    const institution = (u.institution || "").toLowerCase();
    return (
      name.includes(q) ||
      email.includes(q) ||
      username.includes(q) ||
      memberCode.includes(q) ||
      institution.includes(q)
    );
  });

  const pendingRecruitCount = mergedRecruitmentApps.filter(
    (a) => a.status === "pending"
  ).length;

  const filteredRecruitment = mergedRecruitmentApps.filter((a) => {
    const q = searchQuery.toLowerCase();
    const matchQuery =
      !searchQuery ||
      (a.name || "").toLowerCase().includes(q) ||
      (a.email || "").toLowerCase().includes(q) ||
      (a.institution || "").toLowerCase().includes(q) ||
      (a.classLevel || "").toLowerCase().includes(q) ||
      (a.department || "").toLowerCase().includes(q);
    const matchStatus = recruitmentFilter === "all" || a.status === recruitmentFilter;
    return matchQuery && matchStatus;
  });

  const pendingProfileReqCount = profileRequests.filter(
    (r) => r.status === "pending"
  ).length;

  const filteredProfileRequests = profileRequests.filter((r) => {
    const q = searchQuery.toLowerCase();
    const matchQuery =
      !searchQuery ||
      (r.memberName || "").toLowerCase().includes(q) ||
      (r.memberCode || "").toLowerCase().includes(q) ||
      (r.currentEmail || "").toLowerCase().includes(q) ||
      (r.requestedValues?.email || "").toLowerCase().includes(q) ||
      (r.requestedValues?.name || "").toLowerCase().includes(q);
    const matchStatus = profileReqFilter === "all" || r.status === profileReqFilter;
    return matchQuery && matchStatus;
  });

  const handleReviewProfileRequest = async (
    reqItem: ProfileChangeRequestDoc,
    action: "approve" | "reject"
  ) => {
    if (!currentUser || reviewingProfileId) return;
    setReviewingProfileId(reqItem.id);
    setProfileReviewBanner(null);

    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch("/api/profile-change-requests/review", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          requestId: reqItem.id,
          action,
          adminNote: (profileAdminNotes[reqItem.id] || "").trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setProfileReviewBanner({
          type: "error",
          summary: `Failed to ${action} ${reqItem.memberName}'s request`,
          detail: data?.error || "Server error.",
        });
        return;
      }

      if (role !== "admin") {
        await fetchProfileRequestsViaApi();
      }

      if (action === "approve") {
        setProfileReviewBanner({
          type: data.verificationEmailSent ? "warning" : "success",
          summary: `Approved ${reqItem.memberName} (${reqItem.memberCode}) — all changes updated on server ✓`,
          detail: data.verificationEmailSent
            ? `Portal login immediately accepts "${data.updatedEmail}", and a Firebase verification link was also emailed to finish Auth sync.`
            : reqItem.emailChangeRequested || reqItem.passwordChangeRequested
            ? `Login credentials updated on the server (${data.updatedEmail}).`
            : "Member profile database updated.",
        });
      } else {
        setProfileReviewBanner({
          type: "warning",
          summary: `Declined profile change request for ${reqItem.memberName} (${reqItem.memberCode}).`,
        });
      }
    } catch (err: any) {
      setProfileReviewBanner({
        type: "error",
        summary: `Error reviewing request: ${err?.message || "Unexpected failure"}`,
      });
    } finally {
      setReviewingProfileId(null);
    }
  };

  const handleDeleteProfileRequest = async (requestId: string) => {
    if (!currentUser) return;
    if (!window.confirm("Remove this resolved profile change request record?")) return;
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/profile-change-requests?id=${encodeURIComponent(requestId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok && role !== "admin") {
        await fetchProfileRequestsViaApi();
      }
    } catch (err) {
      console.error("Failed to delete profile request:", err);
    }
  };

  const renderCoursePills = (member: any) => {
    if (member.role === "admin") {
      return (
        <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#0369a1" }}>
          All Courses &amp; Classes (Admin)
        </span>
      );
    }
    const list: CourseTrackId[] = Array.isArray(member.allowedCourses)
      ? member.allowedCourses
      : [];
    const hasAllClasses = member.unlockAllClasses === true;
    const customClassCount = Array.isArray(member.unlockedClassIds)
      ? member.unlockedClassIds.filter((x: unknown) => typeof x === "string").length
      : 0;

    if (list.length === 0 && !hasAllClasses && customClassCount === 0) {
      return (
        <span style={{ fontSize: "0.72rem", color: "#9ca3af", fontWeight: 600 }}>
          No courses unlocked
        </span>
      );
    }
    return (
      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginTop: "4px" }}>
        {list.map((cid) => {
          const track = CURRICULUM_COURSES.find((c) => c.id === cid);
          return (
            <span
              key={cid}
              style={{
                fontSize: "0.7rem",
                fontWeight: 700,
                padding: "2px 7px",
                borderRadius: "999px",
                background: "#eaf4ec",
                color: "#166534",
                border: "1px solid #bbf7d0",
              }}
            >
              {track ? track.name : cid}
            </span>
          );
        })}
        {hasAllClasses ? (
          <span
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              padding: "2px 7px",
              borderRadius: "999px",
              background: "#fef3c7",
              color: "#92400e",
              border: "1px solid #fcd34d",
            }}
            title="All live classes unlocked for this member (overrides global class locks)"
          >
            All Classes Unlocked
          </span>
        ) : customClassCount > 0 ? (
          <span
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              padding: "2px 7px",
              borderRadius: "999px",
              background: "#eff6ff",
              color: "#1d4ed8",
              border: "1px solid #bfdbfe",
            }}
            title="Individual classes unlocked for this member in addition to global unlocks"
          >
            +{customClassCount} Custom Class{customClassCount === 1 ? "" : "es"}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <div>
      <div
        style={{
          marginBottom: "2rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <h1 style={{ fontSize: "2rem", color: "var(--text-primary)" }}>
            Member &amp; Role Management
          </h1>
          <p style={{ color: "var(--text-secondary)" }}>
            Manage active members, grant course access, create offline logins, and review
            recruitment applications.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            placeholder="Search name, ID, email, school..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={styles.input}
            style={{ maxWidth: "260px", padding: "0.6rem 1rem" }}
          />
          <button
            type="button"
            onClick={() => {
              setCreateError("");
              setCreatedCredentials(null);
              setCopiedCreateWelcome(false);
              setCreateModalOpen(true);
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              padding: "0.65rem 1.05rem",
              borderRadius: "9px",
              border: "none",
              background: "#6B0F24",
              color: "#ffffff",
              fontWeight: 750,
              fontSize: "0.85rem",
              cursor: "pointer",
            }}
          >
            <UserPlus size={16} />
            <span>Create Member Profile</span>
          </button>
        </div>
      </div>

      {/* Tab Switcher: Active Members vs Recruitment Applications */}
      <div className={styles.tabsBar}>
        <button
          type="button"
          onClick={() => setActiveTab("members")}
          className={`${styles.tabBtn} ${activeTab === "members" ? styles.tabBtnActive : ""}`}
        >
          <Users size={16} />
          <span>Active Team &amp; RBAC</span>
          <span className={styles.tabBadge}>{activeMembers.length}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("recruitment")}
          className={`${styles.tabBtn} ${
            activeTab === "recruitment" ? styles.tabBtnActive : ""
          }`}
        >
          <UserPlus size={16} />
          <span>Recruitment Applications</span>
          {pendingRecruitCount > 0 ? (
            <span
              className={styles.tabBadge}
              style={{ background: "#F5B800", color: "#111827" }}
            >
              {pendingRecruitCount} Pending
            </span>
          ) : (
            <span className={styles.tabBadge}>{mergedRecruitmentApps.length}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("profile_requests")}
          className={`${styles.tabBtn} ${
            activeTab === "profile_requests" ? styles.tabBtnActive : ""
          }`}
        >
          <UserCog size={16} />
          <span>Profile Change Requests</span>
          {pendingProfileReqCount > 0 ? (
            <span
              className={styles.tabBadge}
              style={{ background: "#F5B800", color: "#111827" }}
            >
              {pendingProfileReqCount} Pending
            </span>
          ) : (
            <span className={styles.tabBadge}>{profileRequests.length}</span>
          )}
        </button>
      </div>

      {activeTab === "members" && (
        <>
          {/* Desktop View: Multi-Column Data Table */}
          <div
            className={`glass-panel ${styles.desktopTableContainer}`}
            style={{ padding: "1.5rem" }}
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Contact &amp; School</th>
                  <th>Status</th>
                  <th>Role &amp; Course Access</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      style={{
                        padding: "2rem",
                        textAlign: "center",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {activeMembers.length === 0
                        ? "No active members yet."
                        : "No matching active members found."}
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const badge = getUserRoleBadge(u);
                    const isSelf = u.id === currentUser?.uid;

                    return (
                      <tr key={u.id}>
                        <td>
                          <div style={{ color: "var(--text-primary)", fontWeight: "bold" }}>
                            {u.name || "N/A"}{" "}
                            {isSelf && (
                              <span style={{ color: "#00d2ff", fontSize: "0.8rem" }}>
                                (You)
                              </span>
                            )}
                          </div>
                          <div style={{ color: "var(--accent-primary)", fontSize: "0.82rem" }}>
                            {u.memberCode ? `${u.memberCode} • ` : ""}@{u.username || "member"}
                          </div>
                        </td>
                        <td>
                          <div style={{ color: "var(--text-secondary)", fontSize: "0.88rem" }}>
                            {u.email}
                          </div>
                          <div style={{ color: "var(--text-secondary)", fontSize: "0.78rem" }}>
                            {u.phone || "No phone"}
                            {u.classLevel ? ` • ${u.classLevel}` : ""}
                            {u.institution ? ` · ${u.institution}` : ""}
                          </div>
                        </td>
                        <td>
                          <select
                            value={u.role || "member"}
                            onChange={(e) => handleDirectStatusChange(u.id, e.target.value)}
                            disabled={isSelf && u.role === "admin"}
                            className={styles.statusSelect}
                            style={{
                              color:
                                u.role === "admin"
                                  ? "#00d2ff"
                                  : u.role === "declined"
                                  ? "#ff5555"
                                  : "var(--text-primary)",
                              cursor: isSelf ? "default" : "pointer",
                            }}
                          >
                            <option value="pending">Pending</option>
                            <option value="member">Active Member</option>
                            <option value="admin">Full Admin</option>
                            <option value="declined">Declined</option>
                          </select>
                        </td>
                        <td>
                          <span
                            style={{
                              color: badge.color,
                              background: badge.background,
                              padding: "0.28rem 0.65rem",
                              borderRadius: "6px",
                              fontSize: "0.82rem",
                              fontWeight: "600",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.4rem",
                              border: `1px solid ${badge.color}33`,
                            }}
                          >
                            {badge.label}
                          </span>
                          <div>{renderCoursePills(u)}</div>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div
                            style={{
                              display: "inline-flex",
                              gap: "0.45rem",
                              alignItems: "center",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenRoleModal(u)}
                              style={{
                                background: "rgba(168, 85, 247, 0.14)",
                                border: "1px solid rgba(168, 85, 247, 0.35)",
                                color: "#7e22ce",
                                padding: "0.4rem 0.75rem",
                                borderRadius: "6px",
                                cursor: "pointer",
                                fontSize: "0.8rem",
                                fontWeight: "700",
                                whiteSpace: "nowrap",
                              }}
                              title="Assign roles and course track access"
                            >
                              🛡️ Access &amp; Roles
                            </button>

                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => handleOpenResetModal(u)}
                                style={{
                                  background: "rgba(245, 184, 0, 0.16)",
                                  border: "1px solid rgba(217, 119, 6, 0.38)",
                                  color: "#92400e",
                                  padding: "0.4rem 0.75rem",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  fontSize: "0.8rem",
                                  fontWeight: "700",
                                  whiteSpace: "nowrap",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "0.3rem",
                                }}
                                title="Reset forgotten password & copy temporary access instructions"
                              >
                                <KeyRound size={13} />
                                <span>Reset PW</span>
                              </button>
                            )}

                            <Link
                              href={`/dashboard/members/${u.id}`}
                              style={{
                                background: "rgba(0, 210, 255, 0.14)",
                                border: "1px solid rgba(0, 210, 255, 0.3)",
                                color: "#0369a1",
                                padding: "0.4rem 0.75rem",
                                borderRadius: "6px",
                                fontSize: "0.8rem",
                                textDecoration: "none",
                                fontWeight: "700",
                              }}
                            >
                              Profile
                            </Link>

                            {!isSelf && (
                              <button
                                onClick={() => handleDeleteUser(u.id, u.email)}
                                style={{
                                  background: "rgba(255, 85, 85, 0.12)",
                                  border: "1px solid rgba(255, 85, 85, 0.3)",
                                  color: "#dc2626",
                                  padding: "0.4rem 0.75rem",
                                  borderRadius: "6px",
                                  cursor: "pointer",
                                  fontSize: "0.8rem",
                                  fontWeight: "600",
                                }}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile View: Dedicated Member Cards */}
          <div className={styles.mobileCardsContainer}>
            {filteredUsers.length === 0 ? (
              <div
                className="glass-panel"
                style={{
                  padding: "2rem",
                  textAlign: "center",
                  color: "var(--text-secondary)",
                }}
              >
                {activeMembers.length === 0
                  ? "No active members yet."
                  : "No matching active members found."}
              </div>
            ) : (
              filteredUsers.map((u) => {
                const badge = getUserRoleBadge(u);
                const isSelf = u.id === currentUser?.uid;
                const initials = (u.name || u.email || "M").substring(0, 2).toUpperCase();

                return (
                  <div key={u.id} className={styles.memberCard}>
                    <div className={styles.cardTop}>
                      <div className={styles.avatarCircle}>{initials}</div>
                      <div className={styles.cardDetails}>
                        <div className={styles.memberName}>
                          {u.name || "N/A"}{" "}
                          {isSelf && (
                            <span style={{ color: "#00d2ff", fontSize: "0.75rem" }}>(You)</span>
                          )}
                        </div>
                        <div className={styles.memberUsername}>
                          {u.memberCode ? `${u.memberCode} • ` : ""}@{u.username || "member"}
                        </div>
                        <div className={styles.memberContact}>{u.email}</div>
                        {u.phone && <div className={styles.memberContact}>📞 {u.phone}</div>}
                        {(u.classLevel || u.institution) && (
                          <div className={styles.memberContact}>
                            {[u.classLevel, u.institution].filter(Boolean).join(" · ")}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className={styles.badgesRow}>
                      <span
                        style={{
                          color: badge.color,
                          background: badge.background,
                          padding: "0.25rem 0.6rem",
                          borderRadius: "6px",
                          fontSize: "0.8rem",
                          fontWeight: "600",
                          border: `1px solid ${badge.color}33`,
                        }}
                      >
                        {badge.label}
                      </span>

                      <select
                        value={u.role || "member"}
                        onChange={(e) => handleDirectStatusChange(u.id, e.target.value)}
                        disabled={isSelf && u.role === "admin"}
                        className={styles.statusSelect}
                        style={{
                          color:
                            u.role === "admin"
                              ? "#00d2ff"
                              : u.role === "declined"
                              ? "#ff5555"
                              : "var(--text-primary)",
                          cursor: isSelf ? "default" : "pointer",
                        }}
                      >
                        <option value="pending">Status: Pending</option>
                        <option value="member">Status: Active</option>
                        <option value="admin">Status: Admin</option>
                        <option value="declined">Status: Declined</option>
                      </select>
                    </div>

                    <div>{renderCoursePills(u)}</div>

                    <div className={styles.mobileActionsGrid}>
                      <button
                        type="button"
                        onClick={() => handleOpenRoleModal(u)}
                        className={`${styles.mobileBtn} ${styles.roleBtn}`}
                      >
                        🛡️ Access &amp; Roles
                      </button>

                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleOpenResetModal(u)}
                          className={styles.mobileBtn}
                          style={{
                            background: "rgba(245, 184, 0, 0.16)",
                            border: "1px solid rgba(217, 119, 6, 0.38)",
                            color: "#92400e",
                            fontWeight: 700,
                          }}
                        >
                          🔑 Reset Password
                        </button>
                      )}

                      <Link
                        href={`/dashboard/members/${u.id}`}
                        className={`${styles.mobileBtn} ${styles.profileBtn}`}
                      >
                        Profile
                      </Link>

                      {!isSelf && (
                        <button
                          onClick={() => handleDeleteUser(u.id, u.email)}
                          className={`${styles.mobileBtn} ${styles.deleteBtn}`}
                        >
                          Delete Member
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {activeTab === "recruitment" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          {/* Status filter bar */}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            {["pending", "approved", "rejected", "all"].map((st) => {
              const count =
                st === "all"
                  ? mergedRecruitmentApps.length
                  : mergedRecruitmentApps.filter((a) => a.status === st).length;
              const isSel = recruitmentFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setRecruitmentFilter(st)}
                  style={{
                    padding: "0.45rem 0.9rem",
                    borderRadius: "8px",
                    border: `1px solid ${
                      isSel ? "#9c6f18" : "var(--border-subtle, #dfd7cc)"
                    }`,
                    background: isSel ? "#6B0F24" : "var(--bg-secondary, #ffffff)",
                    color: isSel ? "#ffffff" : "var(--text-secondary, #6f665e)",
                    fontWeight: 700,
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    textTransform: "capitalize",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                  }}
                >
                  <span>{st}</span>
                  <span
                    style={{
                      padding: "0.1rem 0.4rem",
                      borderRadius: "999px",
                      fontSize: "0.7rem",
                      background: isSel
                        ? "rgba(255, 255, 255, 0.25)"
                        : "var(--bg-primary, #f7f5f1)",
                      color: isSel ? "#ffffff" : "var(--text-secondary, #6f665e)",
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Ready-Made Welcome Message Settings Bar */}
          <div
            style={{
              padding: "0.85rem 1.05rem",
              borderRadius: "10px",
              background: "#faf8f4",
              border: "1px solid #e5dccf",
              display: "flex",
              flexDirection: "column",
              gap: "0.65rem",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.9rem",
                flexWrap: "wrap",
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontSize: "0.86rem",
                  fontWeight: 700,
                  color: "#6B0F24",
                }}
              >
                <MessageCircle size={16} />
                <span>
                  Manual WhatsApp Welcome Template (Generated ready to copy after approval)
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#6f665e" }}>
                  Next Class Schedule:
                </span>
                <input
                  type="text"
                  value={nextClassSchedule}
                  onChange={(e) => handleClassScheduleChange(e.target.value)}
                  placeholder="Friday at 4:00 PM"
                  style={{
                    padding: "0.35rem 0.65rem",
                    borderRadius: "6px",
                    border: "1px solid #d5cab9",
                    background: "#ffffff",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "#27211d",
                    minWidth: "185px",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowWelcomePreview((v) => !v)}
                  style={{
                    padding: "0.35rem 0.7rem",
                    borderRadius: "6px",
                    border: "1px solid #d5cab9",
                    background: showWelcomePreview ? "#6B0F24" : "#ffffff",
                    color: showWelcomePreview ? "#ffffff" : "#6B0F24",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {showWelcomePreview ? "Hide Template Preview" : "Preview Template"}
                </button>
              </div>
            </div>

            {showWelcomePreview && (
              <pre
                style={{
                  margin: 0,
                  padding: "0.75rem 0.9rem",
                  borderRadius: "8px",
                  background: "#ffffff",
                  border: "1px dashed #c8bcaa",
                  fontFamily: "inherit",
                  fontSize: "0.8rem",
                  lineHeight: 1.5,
                  color: "#27211d",
                  whiteSpace: "pre-wrap",
                }}
              >
                {buildMemberWelcomeMessage({
                  name: "Applicant Name",
                  email: "applicant@email.com",
                  classSchedule: nextClassSchedule,
                  portalUrl:
                    typeof window !== "undefined"
                      ? `${window.location.origin}/portal`
                      : DEFAULT_PORTAL_URL,
                })}
              </pre>
            )}
          </div>

          {welcomeBanner && (
            <div
              style={{
                padding: "1rem 1.15rem",
                borderRadius: "10px",
                background:
                  welcomeBanner.type === "success"
                    ? "#f0fdf4"
                    : welcomeBanner.type === "warning"
                    ? "#fffbeb"
                    : "#fef2f2",
                border: `1px solid ${
                  welcomeBanner.type === "success"
                    ? "#86efac"
                    : welcomeBanner.type === "warning"
                    ? "#fcd34d"
                    : "#fca5a5"
                }`,
                color:
                  welcomeBanner.type === "success"
                    ? "#14532d"
                    : welcomeBanner.type === "warning"
                    ? "#78350f"
                    : "#991b1b",
                display: "flex",
                flexDirection: "column",
                gap: "0.65rem",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: "0.94rem" }}>
                    {welcomeBanner.summary}
                  </div>
                  {welcomeBanner.detail && (
                    <div style={{ fontSize: "0.82rem", marginTop: "0.2rem", opacity: 0.92 }}>
                      {welcomeBanner.detail}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setWelcomeBanner(null)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "inherit",
                    fontSize: "1.2rem",
                    lineHeight: 1,
                    cursor: "pointer",
                  }}
                >
                  &times;
                </button>
              </div>
              {welcomeBanner.messageText && (
                <textarea
                  readOnly
                  rows={8}
                  value={welcomeBanner.messageText}
                  onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                  style={{
                    width: "100%",
                    padding: "0.75rem 0.9rem",
                    borderRadius: "8px",
                    border: "1px solid #bbf7d0",
                    background: "#ffffff",
                    color: "#1f2937",
                    fontFamily: "inherit",
                    fontSize: "0.82rem",
                    lineHeight: 1.5,
                    resize: "vertical",
                  }}
                />
              )}
              {(welcomeBanner.fallbackWaMeUrl || welcomeBanner.messageText) && (
                <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
                  {welcomeBanner.messageText && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(welcomeBanner.messageText || "");
                        setWelcomeBanner((prev) =>
                          prev ? { ...prev, copied: true } : prev
                        );
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "0.48rem 0.95rem",
                        borderRadius: "6px",
                        background: "#15803d",
                        border: "none",
                        color: "#ffffff",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      {welcomeBanner.copied ? <Check size={14} /> : <Copy size={14} />}
                      <span>
                        {welcomeBanner.copied ? "Copied Welcome Message!" : "Copy Welcome Message"}
                      </span>
                    </button>
                  )}
                  {welcomeBanner.fallbackWaMeUrl && (
                    <a
                      href={welcomeBanner.fallbackWaMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "0.48rem 0.95rem",
                        borderRadius: "6px",
                        background: "#ffffff",
                        border: "1px solid #15803d",
                        color: "#15803d",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        textDecoration: "none",
                      }}
                    >
                      <ExternalLink size={14} />
                      <span>Open in Your WhatsApp</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {filteredRecruitment.length === 0 ? (
            <div
              className="glass-panel"
              style={{
                padding: "2.5rem",
                textAlign: "center",
                color: "var(--text-secondary)",
              }}
            >
              No recruitment applications found matching your criteria.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {filteredRecruitment.map((app) => {
                const chosenCourses = getAppCourses(app.key);
                return (
                  <div key={app.key} className={styles.recruitmentCard}>
                    <div className={styles.recruitmentTop}>
                      <div>
                        <h3
                          style={{
                            fontSize: "1.2rem",
                            color: "var(--text-primary)",
                            margin: "0 0 0.25rem 0",
                          }}
                        >
                          {app.name}
                        </h3>
                        <div
                          style={{
                            color: "var(--accent-primary, #9c6f18)",
                            fontSize: "0.88rem",
                            fontWeight: 600,
                          }}
                        >
                          {app.email} &bull; {app.phone || "No phone"}
                        </div>
                        <div
                          style={{
                            color: "var(--text-secondary)",
                            fontSize: "0.85rem",
                            marginTop: "0.3rem",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "0.75rem",
                          }}
                        >
                          {app.gender && (
                            <span>
                              Gender: <strong>{app.gender}</strong>
                            </span>
                          )}
                          {app.classLevel && (
                            <span>
                              Class: <strong>{app.classLevel}</strong>
                            </span>
                          )}
                          {(app.institution || app.department) && (
                            <span>
                              School / Institution:{" "}
                              <strong>{app.institution || app.department}</strong>
                            </span>
                          )}
                          {app.submittedAt && (
                            <span>
                              &bull; Submitted:{" "}
                              {new Date(app.submittedAt).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        <span
                          style={{
                            padding: "0.3rem 0.8rem",
                            borderRadius: "6px",
                            fontSize: "0.75rem",
                            fontWeight: 800,
                            textTransform: "uppercase",
                            letterSpacing: "0.5px",
                            backgroundColor:
                              app.status === "pending"
                                ? "rgba(245, 184, 0, 0.15)"
                                : app.status === "approved"
                                ? "rgba(16, 185, 129, 0.15)"
                                : "rgba(220, 38, 38, 0.15)",
                            color:
                              app.status === "pending"
                                ? "#9c6f18"
                                : app.status === "approved"
                                ? "#15803d"
                                : "#dc2626",
                            border: `1px solid ${
                              app.status === "pending"
                                ? "rgba(245, 184, 0, 0.35)"
                                : app.status === "approved"
                                ? "rgba(16, 185, 129, 0.35)"
                                : "rgba(220, 38, 38, 0.35)"
                            }`,
                          }}
                        >
                          {app.status}
                        </span>
                      </div>
                    </div>

                    {app.skills && (
                      <div
                        style={{
                          background: "var(--bg-primary, #f7f5f1)",
                          padding: "0.75rem 1rem",
                          borderRadius: "8px",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "0.74rem",
                            color: "var(--text-secondary)",
                            fontWeight: 800,
                            textTransform: "uppercase",
                            marginBottom: "0.2rem",
                          }}
                        >
                          Key Skills &amp; Experience
                        </div>
                        <div
                          style={{
                            color: "var(--text-primary)",
                            fontSize: "0.9rem",
                            lineHeight: 1.45,
                          }}
                        >
                          {app.skills}
                        </div>
                      </div>
                    )}

                    {app.reason && (
                      <div>
                        <div
                          style={{
                            fontSize: "0.74rem",
                            color: "var(--text-secondary)",
                            fontWeight: 800,
                            textTransform: "uppercase",
                            marginBottom: "0.2rem",
                          }}
                        >
                          Reason for Joining RoboBee Innovators
                        </div>
                        <div
                          style={{
                            color: "var(--text-primary)",
                            fontSize: "0.9rem",
                            lineHeight: 1.45,
                          }}
                        >
                          {app.reason}
                        </div>
                      </div>
                    )}

                    {app.status !== "approved" && (
                      <div
                        style={{
                          padding: "0.65rem 0.85rem",
                          borderRadius: "8px",
                          background: "#faf8f4",
                          border: "1px solid #eee8df",
                          display: "flex",
                          alignItems: "center",
                          gap: "0.85rem",
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontSize: "0.78rem",
                            fontWeight: 800,
                            color: "#6b0f24",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                          }}
                        >
                          <BookOpen size={14} />
                          Grant Course Access on Approval:
                        </span>
                        {CURRICULUM_COURSES.map((course) => {
                          const checked = chosenCourses.includes(course.id);
                          return (
                            <label
                              key={course.id}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                fontSize: "0.82rem",
                                fontWeight: 650,
                                cursor: "pointer",
                                color: "#27211d",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAppCourse(app.key, course.id)}
                                style={{ accentColor: "#6B0F24" }}
                              />
                              <span>{course.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    <div className={styles.recruitmentActions}>
                      {app.status !== "approved" && (
                        <button
                          type="button"
                          disabled={approvingAppKey === app.key}
                          onClick={() => handleUpdateAppStatus(app, "approved")}
                          className={styles.btnApprove}
                        >
                          {approvingAppKey === app.key ? "Approving..." : "Approve Recruit"}
                        </button>
                      )}
                      {app.status === "approved" && (
                        <button
                          type="button"
                          onClick={() => showReadyMadeWelcomeMessage(app, false)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "0.45rem 0.85rem",
                            borderRadius: "6px",
                            border: "1px solid #15803d",
                            background: "#f0fdf4",
                            color: "#15803d",
                            fontSize: "0.8rem",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          <Copy size={14} />
                          <span>Show / Copy Welcome Message</span>
                        </button>
                      )}
                      {app.status !== "rejected" && (
                        <button
                          type="button"
                          onClick={() => handleUpdateAppStatus(app, "rejected")}
                          className={styles.btnReject}
                        >
                          Reject
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteApp(app)}
                        style={{
                          background: "transparent",
                          color: "var(--text-secondary)",
                          border: "1px solid var(--border-subtle, #dfd7cc)",
                          padding: "0.45rem 0.85rem",
                          borderRadius: "6px",
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          cursor: "pointer",
                          marginLeft: "auto",
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "profile_requests" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            {["pending", "approved", "rejected", "cancelled", "all"].map((st) => {
              const count =
                st === "all"
                  ? profileRequests.length
                  : profileRequests.filter((r) => r.status === st).length;
              const isSel = profileReqFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setProfileReqFilter(st)}
                  style={{
                    padding: "0.45rem 0.9rem",
                    borderRadius: "8px",
                    border: `1px solid ${
                      isSel ? "#9c6f18" : "var(--border-subtle, #dfd7cc)"
                    }`,
                    background: isSel ? "#6B0F24" : "var(--bg-secondary, #ffffff)",
                    color: isSel ? "#ffffff" : "var(--text-secondary, #6f665e)",
                    fontWeight: 700,
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    textTransform: "capitalize",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                  }}
                >
                  <span>{st}</span>
                  <span
                    style={{
                      padding: "0.1rem 0.4rem",
                      borderRadius: "999px",
                      fontSize: "0.7rem",
                      background: isSel
                        ? "rgba(255, 255, 255, 0.25)"
                        : "var(--bg-primary, #f7f5f1)",
                      color: isSel ? "#ffffff" : "var(--text-secondary, #6f665e)",
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {profileReviewBanner && (
            <div
              style={{
                padding: "0.9rem 1.05rem",
                borderRadius: "10px",
                background:
                  profileReviewBanner.type === "success"
                    ? "#f0fdf4"
                    : profileReviewBanner.type === "warning"
                    ? "#fffbeb"
                    : "#fef2f2",
                border: `1px solid ${
                  profileReviewBanner.type === "success"
                    ? "#86efac"
                    : profileReviewBanner.type === "warning"
                    ? "#fcd34d"
                    : "#fca5a5"
                }`,
                color:
                  profileReviewBanner.type === "success"
                    ? "#14532d"
                    : profileReviewBanner.type === "warning"
                    ? "#78350f"
                    : "#991b1b",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>
                    {profileReviewBanner.summary}
                  </div>
                  {profileReviewBanner.detail && (
                    <div style={{ fontSize: "0.8rem", marginTop: "0.2rem" }}>
                      {profileReviewBanner.detail}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setProfileReviewBanner(null)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "inherit",
                    fontSize: "1.2rem",
                    cursor: "pointer",
                    lineHeight: 1,
                  }}
                >
                  &times;
                </button>
              </div>
            </div>
          )}

          {filteredProfileRequests.length === 0 ? (
            <div
              className="glass-panel"
              style={{
                padding: "2.5rem",
                textAlign: "center",
                color: "var(--text-secondary)",
              }}
            >
              No profile change requests found matching this filter.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {filteredProfileRequests.map((reqItem) => {
                const diffs = computeProfileDiffs(
                  reqItem.currentValues,
                  reqItem.requestedValues
                );
                const isBusy = reviewingProfileId === reqItem.id;

                return (
                  <div key={reqItem.id} className={styles.recruitmentCard}>
                    <div className={styles.recruitmentTop}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
                          <h3
                            style={{
                              fontSize: "1.18rem",
                              color: "var(--text-primary)",
                              margin: 0,
                            }}
                          >
                            {reqItem.memberName}
                          </h3>
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "0.75rem",
                              fontWeight: 800,
                              color: "#6B0F24",
                              background: "rgba(107, 15, 36, 0.08)",
                              border: "1px solid rgba(107, 15, 36, 0.25)",
                              padding: "0.2rem 0.55rem",
                              borderRadius: "6px",
                            }}
                          >
                            <Lock size={11} />
                            <span>{reqItem.memberCode} (Locked)</span>
                          </span>
                        </div>
                        <div
                          style={{
                            color: "var(--accent-primary, #9c6f18)",
                            fontSize: "0.86rem",
                            fontWeight: 600,
                            marginTop: "0.25rem",
                          }}
                        >
                          Current Email: {reqItem.currentEmail} &bull; Requested:{" "}
                          {new Date(reqItem.createdAt).toLocaleString()}
                        </div>
                        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", marginTop: "0.45rem" }}>
                          {reqItem.emailChangeRequested && (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                fontSize: "0.74rem",
                                fontWeight: 800,
                                background: "#eff6ff",
                                color: "#1d4ed8",
                                border: "1px solid #bfdbfe",
                                padding: "0.2rem 0.55rem",
                                borderRadius: "999px",
                              }}
                            >
                              <Mail size={12} />
                              <span>Login Email Change</span>
                            </span>
                          )}
                          {reqItem.passwordChangeRequested && (
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                fontSize: "0.74rem",
                                fontWeight: 800,
                                background: "#fef3c7",
                                color: "#92400e",
                                border: "1px solid #fcd34d",
                                padding: "0.2rem 0.55rem",
                                borderRadius: "999px",
                              }}
                            >
                              <KeyRound size={12} />
                              <span>Password Change</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        style={{
                          padding: "0.3rem 0.8rem",
                          borderRadius: "6px",
                          fontSize: "0.75rem",
                          fontWeight: 800,
                          textTransform: "uppercase",
                          backgroundColor:
                            reqItem.status === "pending"
                              ? "rgba(245, 184, 0, 0.15)"
                              : reqItem.status === "approved"
                              ? "rgba(16, 185, 129, 0.15)"
                              : "rgba(220, 38, 38, 0.12)",
                          color:
                            reqItem.status === "pending"
                              ? "#9c6f18"
                              : reqItem.status === "approved"
                              ? "#15803d"
                              : "#dc2626",
                          border: `1px solid ${
                            reqItem.status === "pending"
                              ? "rgba(245, 184, 0, 0.35)"
                              : reqItem.status === "approved"
                              ? "rgba(16, 185, 129, 0.35)"
                              : "rgba(220, 38, 38, 0.3)"
                          }`,
                        }}
                      >
                        {reqItem.status}
                      </span>
                    </div>

                    {/* Field-by-field Before -> After comparison table */}
                    <div
                      style={{
                        borderRadius: "8px",
                        border: "1px solid #e6ddd0",
                        overflow: "hidden",
                        background: "#ffffff",
                      }}
                    >
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                        <thead>
                          <tr style={{ background: "#faf8f4", textAlign: "left", color: "#6f665e" }}>
                            <th style={{ padding: "0.55rem 0.8rem", borderBottom: "1px solid #e6ddd0" }}>
                              Field
                            </th>
                            <th style={{ padding: "0.55rem 0.8rem", borderBottom: "1px solid #e6ddd0" }}>
                              Current Value
                            </th>
                            <th style={{ padding: "0.55rem 0.8rem", borderBottom: "1px solid #e6ddd0" }}>
                              Requested New Value
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {diffs.map((d) => (
                            <tr key={d.field} style={{ borderBottom: "1px solid #f1ece4" }}>
                              <td style={{ padding: "0.55rem 0.8rem", fontWeight: 700, color: "#27211d" }}>
                                {d.label}
                              </td>
                              <td style={{ padding: "0.55rem 0.8rem", color: "#6f665e" }}>
                                {d.before || <em style={{ opacity: 0.6 }}>(empty)</em>}
                              </td>
                              <td style={{ padding: "0.55rem 0.8rem", fontWeight: 750, color: "#6B0F24" }}>
                                {d.after || <em style={{ opacity: 0.6 }}>(cleared)</em>}
                              </td>
                            </tr>
                          ))}
                          {reqItem.passwordChangeRequested && (
                            <tr>
                              <td style={{ padding: "0.55rem 0.8rem", fontWeight: 700, color: "#27211d" }}>
                                Login Password
                              </td>
                              <td style={{ padding: "0.55rem 0.8rem", color: "#6f665e" }}>
                                &bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;
                              </td>
                              <td style={{ padding: "0.55rem 0.8rem", fontWeight: 750, color: "#6B0F24" }}>
                                New Password Ready to Apply on Server (Encrypted)
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div style={{ fontSize: "0.78rem", color: "#6f665e", display: "flex", alignItems: "center", gap: "5px" }}>
                      <ShieldCheck size={14} color="#6B0F24" />
                      <span>
                        Member ID <strong>{reqItem.memberCode}</strong> cannot be changed and will remain locked.
                      </span>
                    </div>

                    {reqItem.status === "pending" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                        <input
                          type="text"
                          value={profileAdminNotes[reqItem.id] || ""}
                          onChange={(e) =>
                            setProfileAdminNotes((prev) => ({
                              ...prev,
                              [reqItem.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional Admin note (e.g. reason if declining)..."
                          className={styles.input}
                          style={{ padding: "0.55rem 0.85rem", fontSize: "0.84rem" }}
                        />
                        <div className={styles.recruitmentActions}>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReviewProfileRequest(reqItem, "approve")}
                            className={styles.btnApprove}
                          >
                            {isBusy ? "Applying to Server..." : "Approve & Update Server"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReviewProfileRequest(reqItem, "reject")}
                            className={styles.btnReject}
                          >
                            Reject Request
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={styles.recruitmentActions}>
                        <div style={{ fontSize: "0.8rem", color: "#6f665e" }}>
                          {reqItem.reviewedBy && (
                            <span>
                              Reviewed by <strong>{reqItem.reviewedBy}</strong>
                              {reqItem.reviewedAt
                                ? ` on ${new Date(reqItem.reviewedAt).toLocaleDateString()}`
                                : ""}
                            </span>
                          )}
                          {reqItem.adminNote && (
                            <span> &bull; Note: {reqItem.adminNote}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteProfileRequest(reqItem.id)}
                          style={{
                            background: "transparent",
                            color: "var(--text-secondary)",
                            border: "1px solid var(--border-subtle, #dfd7cc)",
                            padding: "0.4rem 0.8rem",
                            borderRadius: "6px",
                            fontSize: "0.78rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            marginLeft: "auto",
                          }}
                        >
                          Delete Record
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Role, Course Access & Permissions Modal */}
      {editingMember && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.72)",
            backdropFilter: "blur(5px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
        >
          <div
            className="glass-panel"
            style={{
              maxWidth: "600px",
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: "2rem",
              borderRadius: "14px",
              background: "#ffffff",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: "1.25rem",
              }}
            >
              <div>
                <h2 style={{ fontSize: "1.4rem", color: "#27211d", marginBottom: "0.25rem" }}>
                  Course Access &amp; Roles
                </h2>
                <p style={{ color: "#6f665e", fontSize: "0.9rem", margin: 0 }}>
                  Configuring access for{" "}
                  <strong>{editingMember.name || editingMember.email}</strong>
                </p>
              </div>
              <button
                onClick={() => setEditingMember(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#6f665e",
                  fontSize: "1.5rem",
                  cursor: "pointer",
                }}
              >
                &times;
              </button>
            </div>

            {/* Course Track Access Checkboxes */}
            <div style={{ marginBottom: "1.25rem" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                  marginBottom: "0.5rem",
                }}
              >
                <label
                  style={{
                    fontSize: "0.9rem",
                    fontWeight: "bold",
                    color: "#27211d",
                    margin: 0,
                  }}
                >
                  Allowed Courses (Locked by Default Unless Checked)
                </label>
                <div style={{ display: "inline-flex", gap: "0.4rem" }}>
                  <button
                    type="button"
                    disabled={selectedPreset === "admin"}
                    onClick={handleSelectAllCourses}
                    style={{
                      padding: "0.25rem 0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #d9aeb8",
                      background: "#fbf0f2",
                      color: "#6B0F24",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: selectedPreset === "admin" ? "not-allowed" : "pointer",
                      opacity: selectedPreset === "admin" ? 0.5 : 1,
                    }}
                  >
                    Grant All Courses
                  </button>
                  <button
                    type="button"
                    disabled={selectedPreset === "admin"}
                    onClick={handleClearAllCourses}
                    style={{
                      padding: "0.25rem 0.6rem",
                      borderRadius: "6px",
                      border: "1px solid #dfd7cc",
                      background: "#f4f1eb",
                      color: "#6f665e",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: selectedPreset === "admin" ? "not-allowed" : "pointer",
                      opacity: selectedPreset === "admin" ? 0.5 : 1,
                    }}
                  >
                    Clear All
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                {CURRICULUM_COURSES.map((course) => {
                  const checked =
                    selectedPreset === "admin" || selectedCourses.includes(course.id);
                  const disabled = selectedPreset === "admin";
                  return (
                    <label
                      key={course.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        padding: "0.7rem 0.9rem",
                        borderRadius: "9px",
                        background: checked ? "#fbf0f2" : "#faf8f4",
                        border: `1px solid ${checked ? "#d9aeb8" : "#e8e0d6"}`,
                        cursor: disabled ? "not-allowed" : "pointer",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => handleToggleCourse(course.id)}
                          style={{ accentColor: "#6B0F24" }}
                        />
                        <div>
                          <div style={{ fontWeight: 750, fontSize: "0.9rem", color: "#27211d" }}>
                            {course.name}
                          </div>
                          <div style={{ fontSize: "0.76rem", color: "#6f665e" }}>
                            {course.levelBadge}
                          </div>
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          color: course.status === "live" ? "#15803d" : "#71614d",
                        }}
                      >
                        {course.status === "live" ? "Live Slides" : "Coming Soon"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Per-Member Class Unlock Override Section */}
            <div style={{ marginBottom: "1.5rem" }}>
              <label
                style={{
                  display: "block",
                  fontSize: "0.9rem",
                  fontWeight: "bold",
                  color: "#27211d",
                  marginBottom: "0.5rem",
                }}
              >
                Class Unlock Access (This Member Only)
              </label>
              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.7rem",
                  padding: "0.8rem 0.95rem",
                  borderRadius: "9px",
                  background:
                    selectedPreset === "admin" || selectedUnlockAllClasses
                      ? "#fffbeb"
                      : "#faf8f4",
                  border: `1px solid ${
                    selectedPreset === "admin" || selectedUnlockAllClasses
                      ? "#fcd34d"
                      : "#e8e0d6"
                  }`,
                  cursor: selectedPreset === "admin" ? "not-allowed" : "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={selectedPreset === "admin" || selectedUnlockAllClasses}
                  disabled={selectedPreset === "admin"}
                  onChange={(e) => setSelectedUnlockAllClasses(e.target.checked)}
                  style={{ marginTop: "0.2rem", accentColor: "#6B0F24" }}
                />
                <div>
                  <div style={{ fontWeight: 750, fontSize: "0.9rem", color: "#27211d" }}>
                    Unlock All Classes for This Member
                  </div>
                  <div style={{ fontSize: "0.77rem", color: "#6f665e", marginTop: "0.18rem", lineHeight: 1.45 }}>
                    Overrides global class locks so this member can open every live class
                    inside their allowed courses immediately, without unlocking classes for
                    other members.
                  </div>
                </div>
              </label>

              {selectedPreset !== "admin" &&
                selectedUnlockAllClasses &&
                selectedCourses.length === 0 && (
                  <div
                    style={{
                      marginTop: "0.45rem",
                      padding: "0.5rem 0.75rem",
                      borderRadius: "7px",
                      background: "#fef3c7",
                      border: "1px solid #fcd34d",
                      color: "#92400e",
                      fontSize: "0.76rem",
                      fontWeight: 600,
                    }}
                  >
                    Note: Check at least one course above so this member can view those
                    unlocked classes.
                  </div>
                )}

              {selectedPreset !== "admin" && !selectedUnlockAllClasses && (
                <div style={{ marginTop: "0.6rem" }}>
                  <button
                    type="button"
                    onClick={() => setShowIndividualClassesPicker((prev) => !prev)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      padding: "0.42rem 0.75rem",
                      borderRadius: "7px",
                      border: "1px solid #d5cab9",
                      background: showIndividualClassesPicker ? "#eff6ff" : "#ffffff",
                      color: showIndividualClassesPicker ? "#1d4ed8" : "#27211d",
                      fontSize: "0.78rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <span>
                      {showIndividualClassesPicker ? "▾" : "▸"} Unlock Specific Classes Only (
                      {selectedMemberClassIds.length} selected)
                    </span>
                  </button>

                  {showIndividualClassesPicker && (
                    <div
                      style={{
                        marginTop: "0.55rem",
                        maxHeight: "240px",
                        overflowY: "auto",
                        padding: "0.75rem",
                        borderRadius: "9px",
                        background: "#faf8f4",
                        border: "1px solid #e5dccf",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.75rem",
                      }}
                    >
                      {CURRICULUM_COURSES.map((course) => {
                        const liveCourseClasses = course.months
                          .flatMap((m) => m.classes)
                          .filter((c) => c.status === "live");
                        if (liveCourseClasses.length === 0) return null;
                        const courseAllowed = selectedCourses.includes(course.id);

                        return (
                          <div key={course.id}>
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: "0.5rem",
                                marginBottom: "0.4rem",
                                flexWrap: "wrap",
                              }}
                            >
                              <div style={{ fontSize: "0.8rem", fontWeight: 800, color: "#6B0F24" }}>
                                {course.name}
                                {!courseAllowed && (
                                  <span
                                    style={{
                                      marginLeft: "0.4rem",
                                      fontSize: "0.7rem",
                                      fontWeight: 600,
                                      color: "#b45309",
                                    }}
                                  >
                                    (course unchecked above)
                                  </span>
                                )}
                              </div>
                              <div style={{ display: "inline-flex", gap: "0.3rem" }}>
                                <button
                                  type="button"
                                  onClick={() => handleSetCourseMemberClasses(course.id, true)}
                                  style={{
                                    padding: "0.15rem 0.45rem",
                                    borderRadius: "5px",
                                    border: "1px solid #d5cab9",
                                    background: "#ffffff",
                                    color: "#27211d",
                                    fontSize: "0.68rem",
                                    fontWeight: 700,
                                    cursor: "pointer",
                                  }}
                                >
                                  All
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSetCourseMemberClasses(course.id, false)}
                                  style={{
                                    padding: "0.15rem 0.45rem",
                                    borderRadius: "5px",
                                    border: "1px solid #d5cab9",
                                    background: "#ffffff",
                                    color: "#6f665e",
                                    fontSize: "0.68rem",
                                    fontWeight: 700,
                                    cursor: "pointer",
                                  }}
                                >
                                  Clear
                                </button>
                              </div>
                            </div>
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
                                gap: "0.35rem",
                              }}
                            >
                              {liveCourseClasses.map((cls) => {
                                const checked = selectedMemberClassIds.includes(cls.id);
                                return (
                                  <label
                                    key={cls.id}
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "0.45rem",
                                      padding: "0.35rem 0.5rem",
                                      borderRadius: "6px",
                                      background: checked ? "#eff6ff" : "#ffffff",
                                      border: `1px solid ${checked ? "#93c5fd" : "#e5dccf"}`,
                                      fontSize: "0.75rem",
                                      color: "#27211d",
                                      cursor: "pointer",
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => handleToggleMemberClass(cls.id)}
                                      style={{ accentColor: "#6B0F24" }}
                                    />
                                    <span>
                                      <strong>{cls.code}:</strong> {cls.shortTitle}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Role Preset Selector */}
            <div style={{ marginBottom: "1.25rem" }}>
              <label
                style={{
                  display: "block",
                  fontSize: "0.9rem",
                  fontWeight: "bold",
                  color: "#27211d",
                  marginBottom: "0.45rem",
                }}
              >
                Role Preset
              </label>
              <select
                value={selectedPreset}
                onChange={(e) => handlePresetChange(e.target.value)}
                className={styles.input}
                style={{ fontSize: "0.92rem" }}
              >
                {ROLE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name} — {preset.description}
                  </option>
                ))}
                <option value="custom">⚙️ Custom Permissions Checklist</option>
              </select>
            </div>

            {/* Custom Role Title */}
            <div style={{ marginBottom: "1.25rem" }}>
              <label
                style={{
                  display: "block",
                  fontSize: "0.9rem",
                  fontWeight: "bold",
                  color: "#27211d",
                  marginBottom: "0.45rem",
                }}
              >
                Role Badge / Title (Optional)
              </label>
              <input
                type="text"
                value={customRoleTitle}
                onChange={(e) => setCustomRoleTitle(e.target.value)}
                placeholder="e.g. Store Manager, Competition Lead"
                className={styles.input}
              />
            </div>

            {/* Granular Task Permissions Checklist */}
            <div style={{ marginBottom: "1.5rem" }}>
              <label
                style={{
                  display: "block",
                  fontSize: "0.9rem",
                  fontWeight: "bold",
                  color: "#27211d",
                  marginBottom: "0.65rem",
                }}
              >
                Specific Admin Privileges
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                {PERMISSION_LIST.map((perm) => {
                  const isChecked =
                    selectedPreset === "admin" || selectedPermissions.includes(perm.key);
                  const isDisabled = selectedPreset === "admin";

                  return (
                    <label
                      key={perm.key}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "0.75rem",
                        padding: "0.75rem",
                        background: isChecked ? "rgba(107, 15, 36, 0.06)" : "#faf8f4",
                        border: isChecked
                          ? "1px solid rgba(107, 15, 36, 0.35)"
                          : "1px solid #e8e0d6",
                        borderRadius: "8px",
                        cursor: isDisabled ? "not-allowed" : "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isDisabled}
                        onChange={() => handleTogglePermission(perm.key)}
                        style={{ marginTop: "0.2rem", accentColor: "#6B0F24" }}
                      />
                      <div>
                        <div style={{ fontWeight: "700", color: "#27211d", fontSize: "0.88rem" }}>
                          {perm.label}
                        </div>
                        <div style={{ fontSize: "0.78rem", color: "#6f665e", marginTop: "0.15rem" }}>
                          {perm.description}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem" }}>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                style={{
                  background: "#f4f1eb",
                  border: "1px solid #dfd7cc",
                  color: "#27211d",
                  padding: "0.7rem 1.25rem",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveRole}
                disabled={isSavingRole}
                style={{
                  background: "#6B0F24",
                  border: "none",
                  color: "#ffffff",
                  padding: "0.7rem 1.35rem",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                {isSavingRole ? "Saving..." : "Save Access & Permissions"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct Offline Member Profile Creation Modal */}
      {createModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.72)",
            backdropFilter: "blur(5px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "1rem",
          }}
        >
          <div
            className="glass-panel"
            style={{
              maxWidth: "560px",
              width: "100%",
              maxHeight: "92vh",
              overflowY: "auto",
              padding: "1.75rem",
              borderRadius: "14px",
              background: "#ffffff",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: "1rem",
              }}
            >
              <div>
                <h2 style={{ fontSize: "1.35rem", color: "#27211d", margin: "0 0 0.25rem 0" }}>
                  Create Member Profile &amp; Login
                </h2>
                <p style={{ color: "#6f665e", fontSize: "0.86rem", margin: 0 }}>
                  For students who joined physically and need an Admin-issued Member ID &amp; login.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#6f665e",
                  fontSize: "1.5rem",
                  cursor: "pointer",
                }}
              >
                &times;
              </button>
            </div>

            {createdCredentials ? (
              <div
                style={{
                  padding: "1.25rem",
                  borderRadius: "12px",
                  background: "#f0fdf4",
                  border: "1px solid #86efac",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <div style={{ fontWeight: 800, color: "#166534", fontSize: "1.05rem" }}>
                  Member Profile Created ✓
                </div>
                <div style={{ fontSize: "0.88rem", color: "#14532d", lineHeight: 1.65 }}>
                  <div>
                    <strong>Member ID:</strong> {createdCredentials.memberCode}
                  </div>
                  <div>
                    <strong>Name:</strong> {createdCredentials.name}
                  </div>
                  <div>
                    <strong>Login Email:</strong> {createdCredentials.email}
                  </div>
                  <div>
                    <strong>Password:</strong> {createdCredentials.password}
                  </div>
                  {createdCredentials.phone && (
                    <div>
                      <strong>Phone:</strong> {createdCredentials.phone}
                    </div>
                  )}
                </div>

                {(() => {
                  const portalUrl =
                    typeof window !== "undefined"
                      ? `${window.location.origin}/portal`
                      : DEFAULT_PORTAL_URL;
                  const readyWelcomeText = buildMemberWelcomeMessage({
                    name: createdCredentials.name,
                    email: createdCredentials.email,
                    memberCode: createdCredentials.memberCode,
                    password: createdCredentials.password,
                    classSchedule: nextClassSchedule.trim() || DEFAULT_CLASS_SCHEDULE,
                    portalUrl,
                  });
                  const manualWaUrl = createdCredentials.phone
                    ? buildWhatsAppDeepLink(createdCredentials.phone, readyWelcomeText)
                    : "";

                  return (
                    <>
                      <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#166534", marginTop: "0.25rem" }}>
                        Ready-Made Welcome Message (copy &amp; send manually on WhatsApp):
                      </div>
                      <textarea
                        readOnly
                        rows={7}
                        value={readyWelcomeText}
                        onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                        style={{
                          width: "100%",
                          padding: "0.65rem 0.8rem",
                          borderRadius: "8px",
                          border: "1px solid #bbf7d0",
                          background: "#ffffff",
                          color: "#1f2937",
                          fontFamily: "inherit",
                          fontSize: "0.79rem",
                          lineHeight: 1.45,
                          resize: "vertical",
                        }}
                      />
                      <div style={{ display: "flex", gap: "0.55rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(readyWelcomeText).then(() => {
                              setCopiedCreateWelcome(true);
                            });
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "0.6rem 1.05rem",
                            borderRadius: "8px",
                            border: "none",
                            background: "#15803d",
                            color: "#fff",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          {copiedCreateWelcome ? <Check size={15} /> : <Copy size={15} />}
                          <span>
                            {copiedCreateWelcome ? "Copied Welcome Message!" : "Copy Welcome Message"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyCredentials}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            padding: "0.6rem 1rem",
                            borderRadius: "8px",
                            border: "1px solid #15803d",
                            background: "#ffffff",
                            color: "#15803d",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          {copiedCreds ? <Check size={15} /> : <Copy size={15} />}
                          <span>{copiedCreds ? "Copied Login Info!" : "Copy Login Only"}</span>
                        </button>
                        {manualWaUrl && (
                          <a
                            href={manualWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              padding: "0.6rem 1rem",
                              borderRadius: "8px",
                              border: "1px solid #15803d",
                              background: "#ffffff",
                              color: "#15803d",
                              fontWeight: 700,
                              textDecoration: "none",
                            }}
                          >
                            <ExternalLink size={15} />
                            <span>Open in Your WhatsApp</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setCreatedCredentials(null);
                            setCopiedCreateWelcome(false);
                            setCreateForm({
                              name: "",
                              email: "",
                              password: "",
                              phone: "",
                              gender: "Male",
                              classLevel: "Class 5",
                              institution: "",
                              role: "member",
                              allowedCourses: ["junior_explorers"],
                              unlockAllClasses: false,
                            });
                          }}
                          style={{
                            padding: "0.6rem 1rem",
                            borderRadius: "8px",
                            border: "1px solid #86efac",
                            background: "#ffffff",
                            color: "#166534",
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          Create Another
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreateModalOpen(false)}
                          style={{
                            padding: "0.6rem 1rem",
                            borderRadius: "8px",
                            border: "1px solid #d1d5db",
                            background: "#ffffff",
                            color: "#374151",
                            fontWeight: 600,
                            cursor: "pointer",
                            marginLeft: "auto",
                          }}
                        >
                          Done
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <form
                onSubmit={handleCreateMemberSubmit}
                style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      className={styles.input}
                      value={createForm.name}
                      onChange={(e) =>
                        setCreateForm((p) => ({ ...p, name: e.target.value }))
                      }
                      placeholder="Student Name"
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      className={styles.input}
                      value={createForm.phone}
                      onChange={(e) =>
                        setCreateForm((p) => ({ ...p, phone: e.target.value }))
                      }
                      placeholder="+880 1XXX-XXXXXX"
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                    Login Email *
                  </label>
                  <input
                    type="email"
                    required
                    className={styles.input}
                    value={createForm.email}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, email: e.target.value }))
                    }
                    placeholder="student@example.com"
                  />
                </div>

                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                    Initial Login Password * (min 6 chars)
                  </label>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <input
                      type="text"
                      required
                      minLength={6}
                      className={styles.input}
                      value={createForm.password}
                      onChange={(e) =>
                        setCreateForm((p) => ({ ...p, password: e.target.value }))
                      }
                      placeholder="Enter or generate password"
                    />
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "0 0.9rem",
                        borderRadius: "8px",
                        border: "1px solid #dfd7cc",
                        background: "#faf8f4",
                        color: "#6b0f24",
                        fontWeight: 700,
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <KeyRound size={14} />
                      <span>Generate</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                      Gender
                    </label>
                    <select
                      className={styles.input}
                      value={createForm.gender}
                      onChange={(e) =>
                        setCreateForm((p) => ({ ...p, gender: e.target.value }))
                      }
                    >
                      {GENDER_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                      Class / Level
                    </label>
                    <select
                      className={styles.input}
                      value={createForm.classLevel}
                      onChange={(e) =>
                        setCreateForm((p) => ({ ...p, classLevel: e.target.value }))
                      }
                    >
                      {CLASS_LEVEL_OPTIONS.map((cls) => (
                        <option key={cls} value={cls}>
                          {cls}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                      School / Institution Name
                    </label>
                    <input
                      type="text"
                      className={styles.input}
                      value={createForm.institution}
                      onChange={(e) =>
                        setCreateForm((p) => ({ ...p, institution: e.target.value }))
                      }
                      placeholder="e.g., Heritage School"
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27211d" }}>
                      Portal Role
                    </label>
                    <select
                      className={styles.input}
                      value={createForm.role}
                      onChange={(e) =>
                        setCreateForm((p) => ({
                          ...p,
                          role: e.target.value as "member" | "admin",
                        }))
                      }
                    >
                      <option value="member">Active Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>

                {createForm.role === "member" && (
                  <div
                    style={{
                      padding: "0.75rem 0.9rem",
                      borderRadius: "9px",
                      background: "#faf8f4",
                      border: "1px solid #e8e0d6",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "0.78rem",
                        fontWeight: 800,
                        color: "#6b0f24",
                        marginBottom: "0.45rem",
                      }}
                    >
                      Grant Course Access:
                    </div>
                    <div style={{ display: "flex", gap: "0.9rem", flexWrap: "wrap" }}>
                      {CURRICULUM_COURSES.map((course) => {
                        const checked = createForm.allowedCourses.includes(course.id);
                        return (
                          <label
                            key={course.id}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              fontSize: "0.84rem",
                              fontWeight: 650,
                              cursor: "pointer",
                              color: "#27211d",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCreateForm((prev) => ({
                                  ...prev,
                                  allowedCourses: checked
                                    ? prev.allowedCourses.filter((c) => c !== course.id)
                                    : [...prev.allowedCourses, course.id],
                                }))
                              }
                              style={{ accentColor: "#6B0F24" }}
                            />
                            <span>{course.name}</span>
                          </label>
                        );
                      })}
                    </div>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "7px",
                        marginTop: "0.6rem",
                        paddingTop: "0.55rem",
                        borderTop: "1px dashed #dfd7cc",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        color: "#92400e",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={createForm.unlockAllClasses}
                        onChange={(e) =>
                          setCreateForm((prev) => ({
                            ...prev,
                            unlockAllClasses: e.target.checked,
                          }))
                        }
                        style={{ accentColor: "#6B0F24" }}
                      />
                      <span>
                        Unlock all live classes in selected courses (overrides global locks)
                      </span>
                    </label>
                  </div>
                )}

                {createError && (
                  <div
                    style={{
                      padding: "0.65rem 0.85rem",
                      borderRadius: "8px",
                      background: "#fef2f2",
                      border: "1px solid #fca5a5",
                      color: "#991b1b",
                      fontSize: "0.84rem",
                    }}
                  >
                    {createError}
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.65rem", marginTop: "0.35rem" }}>
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(false)}
                    style={{
                      padding: "0.65rem 1.15rem",
                      borderRadius: "8px",
                      border: "1px solid #dfd7cc",
                      background: "#f4f1eb",
                      color: "#27211d",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createBusy}
                    style={{
                      padding: "0.65rem 1.3rem",
                      borderRadius: "8px",
                      border: "none",
                      background: "#6B0F24",
                      color: "#ffffff",
                      fontWeight: 750,
                      cursor: createBusy ? "wait" : "pointer",
                    }}
                  >
                    {createBusy ? "Creating Account..." : "Create Profile & Login"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Admin Reset Member Password & Temporary Access Modal */}
      {resetModalMember && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.72)",
            backdropFilter: "blur(5px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1050,
            padding: "1rem",
          }}
        >
          <div
            className="glass-panel"
            style={{
              maxWidth: "580px",
              width: "100%",
              maxHeight: "92vh",
              overflowY: "auto",
              padding: "1.75rem",
              borderRadius: "14px",
              background: "#ffffff",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: "1rem",
              }}
            >
              <div>
                <h2 style={{ fontSize: "1.3rem", color: "#27211d", margin: "0 0 0.25rem 0", display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <KeyRound size={20} color="#6B0F24" />
                  <span>Reset Member Password &amp; Temporary Access</span>
                </h2>
                <p style={{ color: "#6f665e", fontSize: "0.85rem", margin: 0 }}>
                  Issue a temporary password or send a Firebase reset email, then copy the step-by-step instructions to send to the member.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseResetModal}
                disabled={Boolean(resetBusy)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#6f665e",
                  fontSize: "1.5rem",
                  cursor: "pointer",
                }}
                aria-label="Close password reset modal"
              >
                &times;
              </button>
            </div>

            {/* Member Info Strip */}
            <div
              style={{
                padding: "0.8rem 1rem",
                borderRadius: "10px",
                background: "#faf8f4",
                border: "1px solid #e5dccf",
                marginBottom: "1rem",
                fontSize: "0.85rem",
                color: "#27211d",
                lineHeight: 1.5,
              }}
            >
              <div>
                <strong>Member:</strong> {resetModalMember.name || "Member"}{" "}
                {resetModalMember.memberCode ? `(${resetModalMember.memberCode})` : ""}
              </div>
              <div>
                <strong>Login Email:</strong> {resetModalMember.email || "No email"}
              </div>
              {resetModalMember.phone && (
                <div>
                  <strong>WhatsApp / Phone:</strong> {resetModalMember.phone}
                </div>
              )}
            </div>

            {resetResult ? (
              <div
                style={{
                  padding: "1.25rem",
                  borderRadius: "12px",
                  background: "#f0fdf4",
                  border: "1px solid #86efac",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.8rem",
                }}
              >
                <div style={{ fontWeight: 800, color: "#166534", fontSize: "1.05rem" }}>
                  {resetResult.mode === "temp_password"
                    ? "Temporary Access Ready ✓"
                    : "Password Reset Email Sent ✓"}
                </div>

                <div style={{ fontSize: "0.88rem", color: "#14532d", lineHeight: 1.6 }}>
                  <div>
                    <strong>Member ID:</strong> {resetResult.memberCode}
                  </div>
                  <div>
                    <strong>Login Email:</strong> {resetResult.loginEmail}
                  </div>
                  {resetResult.tempPassword && (
                    <div
                      style={{
                        marginTop: "0.35rem",
                        padding: "0.5rem 0.75rem",
                        borderRadius: "8px",
                        background: "#ffffff",
                        border: "1px solid #86efac",
                        display: "inline-block",
                      }}
                    >
                      <strong>Temporary Password:</strong>{" "}
                      <code style={{ fontSize: "1rem", fontWeight: 800, color: "#6B0F24" }}>
                        {resetResult.tempPassword}
                      </code>
                    </div>
                  )}
                </div>

                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#166534" }}>
                  Copy-and-Paste Message with Next-Step Instructions:
                </div>
                <textarea
                  readOnly
                  rows={11}
                  value={resetResult.instructionMessage}
                  onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                  style={{
                    width: "100%",
                    padding: "0.75rem 0.85rem",
                    borderRadius: "8px",
                    border: "1px solid #bbf7d0",
                    background: "#ffffff",
                    color: "#1f2937",
                    fontFamily: "inherit",
                    fontSize: "0.8rem",
                    lineHeight: 1.5,
                    resize: "vertical",
                  }}
                />

                <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(resetResult.instructionMessage).then(() => {
                        setCopiedResetMsg(true);
                        window.setTimeout(() => setCopiedResetMsg(false), 2500);
                      });
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "0.6rem 1.05rem",
                      borderRadius: "8px",
                      border: "none",
                      background: "#15803d",
                      color: "#fff",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {copiedResetMsg ? <Check size={15} /> : <Copy size={15} />}
                    <span>
                      {copiedResetMsg
                        ? "Copied Message & Instructions!"
                        : "Copy Full Message & Instructions"}
                    </span>
                  </button>

                  {resetResult.tempPassword && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(resetResult.tempPassword || "").then(() => {
                          setCopiedResetPw(true);
                          window.setTimeout(() => setCopiedResetPw(false), 2500);
                        });
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "0.6rem 0.95rem",
                        borderRadius: "8px",
                        border: "1px solid #15803d",
                        background: "#ffffff",
                        color: "#15803d",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      {copiedResetPw ? <Check size={15} /> : <Copy size={15} />}
                      <span>{copiedResetPw ? "Copied Password!" : "Copy Password Only"}</span>
                    </button>
                  )}

                  {resetResult.waMeUrl && (
                    <a
                      href={resetResult.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "0.6rem 0.95rem",
                        borderRadius: "8px",
                        border: "1px solid #15803d",
                        background: "#ffffff",
                        color: "#15803d",
                        fontWeight: 700,
                        textDecoration: "none",
                      }}
                    >
                      <MessageCircle size={15} />
                      <span>Send via WhatsApp</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "0.25rem" }}>
                  <button
                    type="button"
                    onClick={handleCloseResetModal}
                    style={{
                      padding: "0.55rem 1.1rem",
                      borderRadius: "8px",
                      border: "1px solid #86efac",
                      background: "#ffffff",
                      color: "#166534",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      color: "#27211d",
                      marginBottom: "0.35rem",
                    }}
                  >
                    Temporary Password (min 6 chars — member will be prompted to change it)
                  </label>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <input
                      type="text"
                      value={resetTempPassword}
                      onChange={(e) => setResetTempPassword(e.target.value)}
                      className={styles.input}
                      style={{
                        flex: 1,
                        padding: "0.62rem 0.85rem",
                        borderRadius: "8px",
                        border: "1px solid #dfd7cc",
                        background: "#ffffff",
                        color: "#27211d",
                        fontFamily: "monospace",
                        fontSize: "0.95rem",
                        fontWeight: 700,
                      }}
                      placeholder="RB-XXXXXXXX"
                    />
                    <button
                      type="button"
                      onClick={() => setResetTempPassword(generateTemporaryPassword())}
                      disabled={Boolean(resetBusy)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.35rem",
                        padding: "0.62rem 0.9rem",
                        borderRadius: "8px",
                        border: "1px solid #dfd7cc",
                        background: "#faf8f4",
                        color: "#27211d",
                        fontWeight: 600,
                        fontSize: "0.82rem",
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <RefreshCw size={14} />
                      <span>Regenerate</span>
                    </button>
                  </div>
                </div>

                {resetError && (
                  <div
                    style={{
                      padding: "0.75rem 0.9rem",
                      borderRadius: "8px",
                      background: resetNeedsServiceAccount ? "#fffbeb" : "#fef2f2",
                      border: `1px solid ${resetNeedsServiceAccount ? "#fcd34d" : "#fca5a5"}`,
                      color: resetNeedsServiceAccount ? "#78350f" : "#991b1b",
                      fontSize: "0.83rem",
                      lineHeight: 1.45,
                    }}
                  >
                    {resetError}
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                  <button
                    type="button"
                    onClick={() => handleExecutePasswordReset("temp_password")}
                    disabled={Boolean(resetBusy)}
                    style={{
                      width: "100%",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "0.5rem",
                      padding: "0.75rem 1.15rem",
                      borderRadius: "8px",
                      border: "none",
                      background: "#6B0F24",
                      color: "#ffffff",
                      fontWeight: 750,
                      fontSize: "0.9rem",
                      cursor: resetBusy ? "wait" : "pointer",
                    }}
                  >
                    <KeyRound size={16} />
                    <span>
                      {resetBusy === "temp_password"
                        ? "Applying Temporary Password..."
                        : "Generate & Apply Temporary Password"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExecutePasswordReset("reset_email")}
                    disabled={Boolean(resetBusy)}
                    style={{
                      width: "100%",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "0.5rem",
                      padding: "0.68rem 1.15rem",
                      borderRadius: "8px",
                      border: "1px solid #dfd7cc",
                      background: "#faf8f4",
                      color: "#27211d",
                      fontWeight: 700,
                      fontSize: "0.86rem",
                      cursor: resetBusy ? "wait" : "pointer",
                    }}
                  >
                    <Mail size={15} />
                    <span>
                      {resetBusy === "reset_email"
                        ? "Sending Reset Email..."
                        : "Send Official Reset Email Link Instead"}
                    </span>
                  </button>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={handleCloseResetModal}
                    disabled={Boolean(resetBusy)}
                    style={{
                      padding: "0.55rem 1rem",
                      borderRadius: "8px",
                      border: "1px solid #dfd7cc",
                      background: "#ffffff",
                      color: "#6f665e",
                      fontWeight: 600,
                      fontSize: "0.83rem",
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
