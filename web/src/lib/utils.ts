import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(
  bytes: number,
  locale: "ru" | "en" = "ru",
): string {
  const unit = locale === "en" ? "B" : "Б";
  if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${unit}`;
  if (bytes < 1024) return `${bytes} ${unit}`;
  const kib = bytes / 1024;
  if (kib < 1024) return `${kib.toFixed(1)} KiB`;
  const mib = kib / 1024;
  return `${mib.toFixed(2)} MiB`;
}
