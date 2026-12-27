import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import Navbar from "@/components/Navbar";
import Providers from "@/components/Providers";
import {
  SITE_CONTACT,
  SITE_DESCRIPTION,
  SITE_MOTTO,
  SITE_NAME,
  SITE_SOCIALS,
  SITE_URL,
} from "@/lib/siteConfig";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

const DEFAULT_TITLE = "RoboBee Innovators | Robotics Lab & STEM Academy in Bangladesh";
const googleVerification =
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim() ||
  "yxMD1NWJrFq-b0qFuSUgrfqv77U0wp74btSlckpt73g";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | RoboBee Innovators",
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "RoboBee Innovators",
    "RoboBee",
    "RoboBee Bangladesh",
    "Robotics Club Narayanganj",
    "Robotics Lab Bangladesh",
    "STEM Academy Narayanganj",
    "Arduino Robotics Bangladesh",
    "Youth Robotics Bangladesh",
    "HydroHelp",
    "WICE Bangladesh",
    "NRC Bangladesh",
    "FIRSO Bangladesh",
  ],
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: "/hero-robot-poster.jpg",
        width: 1920,
        height: 1080,
        alt: "RoboBee Innovators Robotics Lab & STEM Academy in Narayanganj, Bangladesh",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/hero-robot-poster.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  ...(googleVerification
    ? {
        verification: {
          google: googleVerification,
        },
      }
    : {}),
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [
      { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
  },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      alternateName: ["RoboBee", "RoboBEE Innovators", "Robo Innovators"],
      description: SITE_DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": ["EducationalOrganization", "LocalBusiness"],
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      alternateName: ["RoboBee", "RoboBEE Innovators", "Robo Innovators"],
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/icon.png`,
        width: 512,
        height: 512,
      },
      image: `${SITE_URL}/hero-robot-poster.jpg`,
      description: SITE_DESCRIPTION,
      slogan: SITE_MOTTO,
      telephone: SITE_CONTACT.phone,
      founder: {
        "@type": "Person",
        name: "Mostakim Rahman Mahir",
      },
      address: {
        "@type": "PostalAddress",
        streetAddress: SITE_CONTACT.streetAddress,
        addressLocality: SITE_CONTACT.city,
        postalCode: SITE_CONTACT.postalCode,
        addressCountry: SITE_CONTACT.country,
      },
      areaServed: ["Narayanganj", "Dhaka", "Bangladesh"],
      sameAs: [
        SITE_SOCIALS.facebookPage,
        SITE_SOCIALS.facebookGroup,
        SITE_SOCIALS.instagram,
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${outfit.variable}`}
    >
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
        <Providers>
          <Navbar />
          {children}
        </Providers>
      </body>
    </html>
  );
}
