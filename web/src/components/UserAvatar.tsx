import { useEffect, useState } from "react";
import { User } from "lucide-react";

interface UserAvatarProps {
  src?: string | null;
  name?: string;
  className?: string;
  iconClassName?: string;
  showInitial?: boolean;
}

/**
 * Resilient avatar component with automatic broken-image fallback and crisp square framing.
 */
export function UserAvatar({
  src,
  name,
  className = "h-8 w-8 rounded-full",
  iconClassName = "h-4 w-4",
  showInitial = true,
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanSrc = src?.trim();
  const initial = (name ?? "").trim().slice(0, 1).toUpperCase();

  if (cleanSrc && !failed) {
    return (
      <img
        src={cleanSrc}
        alt={name || ""}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`${className} object-cover object-center select-none`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${className} inline-flex items-center justify-center bg-[var(--koma-surface-elevated)] text-[var(--koma-accent)] font-bold select-none`}
    >
      {showInitial && initial ? (
        <span className="text-[0.72em] leading-none">{initial}</span>
      ) : (
        <User className={`${iconClassName} text-[var(--koma-text-muted)]`} />
      )}
    </span>
  );
}
