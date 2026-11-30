import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { CourseTrackId } from "@/lib/curriculumData";

export interface SlideQuestion {
  id: string;
  courseId: CourseTrackId;
  monthNumber: number;
  classId: string;
  classNumber: number;
  classTitle: string;
  slideNumber: number;
  slideTitle: string;
  question: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
  status: "open" | "solved";
  mentorReply?: string;
  solvedBy?: string;
  solvedAt?: any;
  createdAt?: any;
}

export interface SubmitQuestionInput {
  courseId: CourseTrackId;
  monthNumber: number;
  classId: string;
  classNumber: number;
  classTitle: string;
  slideNumber: number;
  slideTitle: string;
  question: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
}

const QUESTIONS_COL = "curriculum_questions";
const PROGRESS_COL = "curriculum_progress";

export async function submitSlideQuestion(input: SubmitQuestionInput): Promise<string> {
  const cleaned = input.question.trim();
  if (cleaned.length < 3) {
    throw new Error("Please write a clear question (at least 3 characters).");
  }
  const ref = await addDoc(collection(db, QUESTIONS_COL), {
    courseId: input.courseId,
    monthNumber: input.monthNumber,
    classId: input.classId,
    classNumber: input.classNumber,
    classTitle: input.classTitle,
    slideNumber: input.slideNumber,
    slideTitle: input.slideTitle,
    question: cleaned.slice(0, 1500),
    studentUid: input.studentUid,
    studentName: input.studentName || input.studentEmail.split("@")[0] || "RoboBee Student",
    studentEmail: input.studentEmail,
    status: "open",
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/**
 * Subscribe to the signed-in student's own questions for a specific class
 * (or all questions if the user is an Admin).
 */
export function subscribeQuestionsForClass(
  classId: string,
  studentUid: string,
  isAdmin: boolean,
  onData: (questions: SlideQuestion[]) => void,
  onError?: (err: Error) => void
) {
  const q = isAdmin
    ? query(collection(db, QUESTIONS_COL), where("classId", "==", classId))
    : query(
        collection(db, QUESTIONS_COL),
        where("studentUid", "==", studentUid),
        where("classId", "==", classId)
      );

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<SlideQuestion, "id">) }))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
      onData(items);
    },
    (err) => {
      console.error("Error subscribing to class slide questions:", err);
      onError?.(err);
    }
  );
}

/**
 * Subscribe to ALL student slide questions across all classes for the Admin Portal.
 */
export function subscribeAllSlideQuestions(
  onData: (questions: SlideQuestion[]) => void,
  onError?: (err: Error) => void
) {
  const q = query(collection(db, QUESTIONS_COL), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SlideQuestion, "id">),
      }));
      onData(items);
    },
    (err) => {
      console.error("Error subscribing to admin slide questions:", err);
      onError?.(err);
    }
  );
}

export async function resolveSlideQuestion(
  questionId: string,
  mentorReply: string,
  solvedBy: string
): Promise<void> {
  await updateDoc(doc(db, QUESTIONS_COL, questionId), {
    status: "solved",
    mentorReply: mentorReply.trim(),
    solvedBy,
    solvedAt: serverTimestamp(),
  });
}

export async function reopenSlideQuestion(questionId: string): Promise<void> {
  await updateDoc(doc(db, QUESTIONS_COL, questionId), {
    status: "open",
  });
}

export async function deleteSlideQuestion(questionId: string): Promise<void> {
  await deleteDoc(doc(db, QUESTIONS_COL, questionId));
}

export async function markSlideViewed(
  userId: string,
  classId: string,
  slideNumber: number
): Promise<void> {
  if (!userId || !classId || slideNumber < 1) return;
  try {
    await setDoc(
      doc(db, PROGRESS_COL, userId),
      {
        userId,
        lastClassId: classId,
        lastSlideNumber: slideNumber,
        updatedAt: serverTimestamp(),
        viewedSlides: {
          [classId]: arrayUnion(slideNumber),
        },
      },
      { merge: true }
    );
  } catch (err) {
    // Non-blocking telemetry
    console.warn("Could not save slide progress:", err);
  }
}

export function subscribeCurriculumProgress(
  userId: string,
  onData: (viewedByClass: Record<string, number[]>) => void
) {
  if (!userId) return () => {};
  return onSnapshot(
    doc(db, PROGRESS_COL, userId),
    (snap) => {
      if (!snap.exists()) {
        onData({});
        return;
      }
      const raw = snap.data()?.viewedSlides || {};
      const parsed: Record<string, number[]> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (Array.isArray(v)) {
          parsed[k] = v.filter((n): n is number => typeof n === "number");
        }
      }
      onData(parsed);
    },
    () => onData({})
  );
}
