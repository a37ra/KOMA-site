import type { SocialLinks } from "@/types/koma";

export const SOCIAL_BRAND_LABELS: Record<keyof SocialLinks, string> = {
  telegram: "Telegram",
  boosty: "Boosty",
  tribute: "Tribute (TG)",
  donationalerts: "DonationAlerts",
  kaspi: "Kaspi",
  kofi: "Ko-fi",
  patreon: "Patreon",
  github: "GitHub",
  website: "Сайт",
};

export function formatSocialBrandLabel(
  kind: keyof SocialLinks,
  locale: "ru" | "en" = "ru",
): string {
  if (kind === "website") {
    return locale === "en" ? "Website" : "Сайт";
  }
  return SOCIAL_BRAND_LABELS[kind];
}

export function SocialBrandIcon({
  kind,
  className = "h-4 w-4",
}: {
  kind: keyof SocialLinks | "discord";
  className?: string;
}) {
  switch (kind) {
    case "discord":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M19.54 5.34A16.5 16.5 0 0 0 15.46 4l-.2.4a15.2 15.2 0 0 1 3.62 1.4 13.7 13.7 0 0 0-13.76 0A15.4 15.4 0 0 1 8.76 4l-.2-.4a16.5 16.5 0 0 0-4.08 1.34C1.9 9.2 1.2 12.96 1.54 16.67a16.7 16.7 0 0 0 5.02 2.55l1.04-1.7a10.7 10.7 0 0 1-1.66-.8l.4-.31a11.8 11.8 0 0 0 11.32 0l.4.31c-.53.31-1.09.58-1.66.8l1.04 1.7a16.6 16.6 0 0 0 5.02-2.55c.41-4.3-.7-8.02-2.92-11.33ZM8.68 14.38c-.99 0-1.8-.91-1.8-2.02 0-1.12.8-2.03 1.8-2.03 1.01 0 1.82.91 1.8 2.03 0 1.11-.8 2.02-1.8 2.02Zm6.64 0c-.99 0-1.8-.91-1.8-2.02 0-1.12.8-2.03 1.8-2.03 1.01 0 1.82.91 1.8 2.03 0 1.11-.79 2.02-1.8 2.02Z" />
        </svg>
      );

    case "telegram":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M21.94 4.66a1.5 1.5 0 0 0-1.64-.28L2.93 11.45a1.25 1.25 0 0 0 .08 2.35l4.42 1.46 1.71 5.26a1.1 1.1 0 0 0 1.86.41l2.54-2.55 4.53 3.33a1.4 1.4 0 0 0 2.19-.85l2.14-14.92a1.5 1.5 0 0 0-.46-1.28ZM9.62 15.6l-.96 3.24-1.24-3.83 9.73-6.48-7.53 7.07Z" />
        </svg>
      );

    case "github":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.475 2 2 6.588 2 12.253c0 4.532 2.862 8.375 6.838 9.73.5.095.687-.222.687-.493 0-.244-.01-1.05-.015-1.905-2.782.618-3.369-1.21-3.369-1.21-.454-1.185-1.11-1.5-1.11-1.5-.908-.636.069-.623.069-.623 1.004.072 1.532 1.057 1.532 1.057.892 1.567 2.341 1.115 2.91.852.091-.664.35-1.115.636-1.371-2.22-.259-4.555-1.14-4.555-5.068 0-1.12.39-2.035 1.03-2.752-.104-.26-.447-1.302.098-2.714 0 0 .84-.276 2.75 1.051A9.38 9.38 0 0 1 12 6.844c.85.004 1.705.118 2.504.346 1.909-1.327 2.748-1.051 2.748-1.051.546 1.412.203 2.454.1 2.714.64.717 1.028 1.632 1.028 2.752 0 3.938-2.339 4.806-4.566 5.06.359.317.678.944.678 1.903 0 1.374-.012 2.482-.012 2.82 0 .273.184.593.692.492C19.14 20.625 22 16.783 22 12.253 22 6.588 17.523 2 12 2Z"
          />
        </svg>
      );

    case "boosty":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M14.65 3 8.1 13.15h4.18L9.65 21l8.25-10.72h-4.38L14.65 3Z" />
        </svg>
      );

    case "tribute":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M12 2.75 19.5 7v10L12 21.25 4.5 17V7L12 2.75Zm0 3.1L7.3 8.5h9.4L12 5.85Zm-1 4.65v6.8h2V10.5h-2Z" />
        </svg>
      );

    case "donationalerts":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M12 3a7 7 0 0 0-7 7v4.2L3.3 16v1.5h17.4V16L19 14.2V10a7 7 0 0 0-7-7Zm-2.2 16a2.2 2.2 0 0 0 4.4 0H9.8Z" />
        </svg>
      );

    case "kaspi":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13Zm4.2 2.5v8h2.2v-3.2l3.1 3.2h2.8L12.5 12l3.6-4h-2.7l-3 3.4V8H8.2Z" />
        </svg>
      );

    case "patreon":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M4 3.5h3.2v17H4v-17Zm11.2 0a6.3 6.3 0 1 0 0 12.6 6.3 6.3 0 0 0 0-12.6Z" />
        </svg>
      );

    case "kofi":
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
          className={className}
        >
          <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h11A1.5 1.5 0 0 1 18 6.5V8h1.25a3.75 3.75 0 0 1 0 7.5H18v.5A3.5 3.5 0 0 1 14.5 19.5h-7A3.5 3.5 0 0 1 4 16V6.5Zm14 3.5v3.5h1.25a1.75 1.75 0 0 0 0-3.5H18Zm-7 5.2 2.55-2.46a1.65 1.65 0 0 0-2.3-2.36L11 10.6l-.25-.22a1.65 1.65 0 0 0-2.3 2.36L11 15.2Z" />
        </svg>
      );

    case "website":
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={className}
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M2.8 12h18.4M12 2.5c2.6 2.6 4 5.9 4 9.5s-1.4 6.9-4 9.5c-2.6-2.6-4-5.9-4-9.5s1.4-6.9 4-9.5Z" />
        </svg>
      );
  }
}
