import { db } from "@/lib/firebase";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { CourseTrackId } from "@/lib/curriculumData";

export const CURRICULUM_ACCESS_DOC_ID = "curriculum_access";

export const ALL_COURSE_TRACK_IDS: CourseTrackId[] = [
  "little_makers",
  "junior_explorers",
  "senior_builders",
  "advanced_robotics",
];

/**
 * Subscribes to the global manual class unlock list stored in `classes/curriculum_access`.
 * If no document exists yet, all classes default to locked ([]) until an admin unlocks them.
 */
export function subscribeUnlockedClasses(
  onUpdate: (unlockedIds: string[]) => void
): () => void {
  const ref = doc(db, "classes", CURRICULUM_ACCESS_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate([]);
        return;
      }
      const data = snap.data();
      const ids = Array.isArray(data?.unlockedClassIds)
        ? data.unlockedClassIds.filter((x): x is string => typeof x === "string")
        : [];
      onUpdate(ids);
    },
    (err) => {
      console.warn("Could not subscribe to curriculum unlock state:", err);
      onUpdate([]);
    }
  );
}

/**
 * Persists the deduplicated array of manually unlocked class IDs (Admin only).
 */
export async function setUnlockedClassIds(
  unlockedClassIds: string[],
  updatedBy?: string
): Promise<void> {
  const cleanIds = Array.from(new Set(unlockedClassIds.filter(Boolean)));
  await setDoc(
    doc(db, "classes", CURRICULUM_ACCESS_DOC_ID),
    {
      unlockedClassIds: cleanIds,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || "Admin",
    },
    { merge: true }
  );
}

/**
 * Toggles a single class ID in the manual unlock list and saves it to Firestore.
 */
export async function toggleClassUnlock(
  classId: string,
  currentIds: string[],
  updatedBy?: string
): Promise<string[]> {
  const exists = currentIds.includes(classId);
  const nextIds = exists
    ? currentIds.filter((id) => id !== classId)
    : [...currentIds, classId];
  await setUnlockedClassIds(nextIds, updatedBy);
  return nextIds;
}

/**
 * Resolves which course tracks a user is authorized to explore.
 * Admins can explore all tracks; members only see courses explicitly granted to them.
 */
export function getMemberAllowedCourses(
  userData: any,
  role: string | null
): CourseTrackId[] {
  if (role === "admin") {
    return ALL_COURSE_TRACK_IDS;
  }
  if (Array.isArray(userData?.allowedCourses)) {
    return userData.allowedCourses.filter((c: unknown): c is CourseTrackId =>
      typeof c === "string" &&
      (ALL_COURSE_TRACK_IDS as string[]).includes(c)
    );
  }
  return [];
}

/**
 * Returns true if the user has an override granting access to all live classes
 * inside their allowed course tracks (admins always have this).
 */
export function hasMemberAllClassesAccess(
  userData: any,
  role: string | null
): boolean {
  return role === "admin" || userData?.unlockAllClasses === true;
}

/**
 * Returns the deduplicated list of individual class IDs explicitly unlocked
 * for this specific member (independent of global class unlocks).
 */
export function getMemberUnlockedClassIds(userData: any): string[] {
  if (!Array.isArray(userData?.unlockedClassIds)) return [];
  return Array.from(
    new Set(
      userData.unlockedClassIds.filter(
        (x: unknown): x is string => typeof x === "string" && x.trim().length > 0
      )
    )
  );
}

/**
 * Returns true if an admin has temporarily paused class slide access for this member.
 * Admins are never paused.
 */
export function isMemberAccessPaused(
  userData: any,
  role: string | null
): boolean {
  return role !== "admin" && userData?.accessPaused === true;
}

/**
 * Returns true if a specific class is unlocked for this member via:
 * - Admin role or per-member `unlockAllClasses: true` override, OR
 * - Global mutual-zone unlock list (`classes/curriculum_access`), OR
 * - Per-member `unlockedClassIds` list.
 * Returns false if the member's class access is paused by Admin.
 */
export function isClassUnlockedForMember(
  classId: string,
  globalUnlockedIds: Set<string> | string[],
  userData: any,
  role: string | null
): boolean {
  if (isMemberAccessPaused(userData, role)) return false;
  if (hasMemberAllClassesAccess(userData, role)) return true;
  if (
    globalUnlockedIds instanceof Set
      ? globalUnlockedIds.has(classId)
      : globalUnlockedIds.includes(classId)
  ) {
    return true;
  }
  return getMemberUnlockedClassIds(userData).includes(classId);
}
