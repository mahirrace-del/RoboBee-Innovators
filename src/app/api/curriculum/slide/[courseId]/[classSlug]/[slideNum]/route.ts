import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

const ALLOWED_COURSES = new Set([
  "junior_explorers",
  "little_makers",
  "senior_builders",
  "advanced_robotics",
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ courseId: string; classSlug: string; slideNum: string }> }
) {
  // Require custom in-app viewer header so direct browser URL navigation cannot save/download slide files
  if (request.headers.get("x-robobee-viewer") !== "1") {
    return NextResponse.json(
      { error: "Slides are view-only inside the RoboBee Member Portal and cannot be downloaded directly." },
      { status: 403 }
    );
  }

  const { courseId, classSlug, slideNum } = await context.params;

  if (!ALLOWED_COURSES.has(courseId)) {
    return NextResponse.json({ error: "Invalid course." }, { status: 400 });
  }
  if (!/^class-\d{2}$/.test(classSlug)) {
    return NextResponse.json({ error: "Invalid class identifier." }, { status: 400 });
  }
  if (!/^\d{1,3}$/.test(slideNum)) {
    return NextResponse.json({ error: "Invalid slide number." }, { status: 400 });
  }

  const padded = String(Number(slideNum)).padStart(2, "0");
  const baseDir = path.resolve(process.cwd(), "private-slides");
  const targetPath = path.resolve(baseDir, courseId, classSlug, `slide-${padded}.webp`);

  // Strict directory confinement check
  if (!targetPath.startsWith(baseDir + path.sep)) {
    return NextResponse.json({ error: "Forbidden path." }, { status: 403 });
  }

  try {
    const bytes = await fs.readFile(targetPath);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Content-Disposition": "inline",
        "Cache-Control": "private, max-age=3600",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Slide not found." }, { status: 404 });
  }
}
