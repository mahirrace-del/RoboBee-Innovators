import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Apply for Membership",
  description:
    "Apply to join RoboBee Innovators Maker Lab in Narayanganj, Bangladesh. Hands-on weekly robotics classes covering Arduino, ESP32, 3D printing, and competitions.",
  alternates: {
    canonical: "/recruitment",
  },
};

export default function RecruitmentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
