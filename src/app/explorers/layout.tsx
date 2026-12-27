import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Junior Explorers Program",
  description:
    "Beginner-friendly robotics, electronics, and coding classes for school students at RoboBee Innovators in Narayanganj, Bangladesh.",
  alternates: {
    canonical: "/explorers",
  },
};

export default function ExplorersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
