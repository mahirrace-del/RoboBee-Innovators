import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Robotics & Arduino Resources",
  description:
    "Guides, circuit references, tools, and maker lab learning resources curated by RoboBee Innovators.",
  alternates: {
    canonical: "/resources",
  },
};

export default function ResourcesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
