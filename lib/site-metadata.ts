import type { Metadata } from "next";
import { SITE_NAME } from "@/lib/site";

export const DEFAULT_SOCIAL_IMAGE = {
  url: "/social-card.png",
  width: 1200,
  height: 630,
  alt: "The Book Prize Index — a source-backed index of fiction and nonfiction book prizes",
};

export function pageMetadata({
  canonical,
  description,
  title,
  generatedImage = false,
}: {
  canonical: string;
  description: string;
  title: string;
  /** True when the route has its own opengraph-image file, which then supplies the share image. */
  generatedImage?: boolean;
}): Metadata {
  const images = generatedImage ? {} : { images: [DEFAULT_SOCIAL_IMAGE] };
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title,
      description,
      url: canonical,
      ...images,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(generatedImage ? {} : { images: [DEFAULT_SOCIAL_IMAGE.url] }),
    },
  };
}
